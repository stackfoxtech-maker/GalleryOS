import { Injectable } from "@nestjs/common";
import { hasPermission, requirePermission } from "../access/access.js";
import { openRequest } from "../approvals/actions.js";
import { Problem } from "../common/problem.js";
import { open, seal } from "../common/secret-box.js";
import { config } from "../config.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { nextNumber, post } from "../finance/ledger.js";
import { financialYear, today } from "../finance/tax.js";

export const PAY_METHODS = ["bank_transfer", "netbanking", "upi", "cheque"] as const;

export interface NewPayout {
  payee_id: string;
  /** What the person saw as due; if a sale has changed since, they look again first. */
  due_minor: number;
  adjustments: { description: string; amount_minor: number }[];
  tds_bps: number;
  tds_section: string | null;
}

export interface BankDetails {
  holder_name: string;
  number: string;
  ifsc: string;
  pan: string | null;
  reason: string;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const REFUSED: Record<string, [string, string]> = {
  sale_not_due: ["A sale has changed", "Reload to see what is due now"],
  statement_out_of_date: ["This statement is out of date", "A sale on it was refunded, paid again or put on hold. Cancel it and prepare a new one"],
  statement_is_fixed: ["This statement can no longer be changed", "Reload the page to see what happened to it"],
};
async function refusing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    const { code, message } = e as { code?: string; message: string };
    const known = code === "23514" && REFUSED[message];
    throw known ? new Problem(409, message, ...known) : e;
  }
}
/** A contact that was merged keeps its papers; they count for the one it became. */
const SAME = (column: string, n = 1) => `(${column} = $${n} OR ${column} IN (SELECT id FROM contacts WHERE merged_into = $${n}))`;

/**
 * S-FIN-01: what artists and other owners are owed for sold works, the statement that shows how, and its payment.
 * The amounts come from the consigned_sales view and nowhere else.
 * shortcut: rupees and Indian bank accounts; the transfer itself is made at the bank and recorded here.
 * shortcut: the ledger gets a share when it is paid; post it when it falls due once the ledger screen (S-FIN-04) exists.
 */
@Injectable()
export class PayoutsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await this.reads(tx);
      const payees = await tx.query(
        `SELECT s.payee_id AS id, coalesce(a.name, c.full_name) AS name, s.due_minor, s.later_minor, s.held_minor, s.pay_by::text AS pay_by, s.pay_by < $1::date AS late
           FROM (SELECT payee_id, coalesce(sum(amount_minor) FILTER (WHERE state IN ('due','reversal')), 0)::bigint AS due_minor, coalesce(sum(amount_minor) FILTER (WHERE state IN ('unpaid','window')), 0)::bigint AS later_minor,
                        coalesce(sum(amount_minor) FILTER (WHERE state = 'held'), 0)::bigint AS held_minor, min(pay_by) FILTER (WHERE state = 'due') AS pay_by
                   FROM consigned_sales GROUP BY 1) s
           LEFT JOIN artists a ON a.id = s.payee_id LEFT JOIN contacts c ON c.id = s.payee_id
          WHERE s.due_minor <> 0 OR s.later_minor <> 0 OR s.held_minor <> 0 ORDER BY s.pay_by NULLS LAST, name, id`,
        [today()],
      );
      const payouts = await tx.query("SELECT id, number, payee_name, net_minor, status, prepared_at, paid_on::text AS paid_on FROM payouts ORDER BY status IN ('paid','cancelled'), id DESC LIMIT 100");
      return { payees: payees.rows, payouts: payouts.rows };
    });
  }

  /** One payee: every sale with its calculation, where they are paid, and their statements. */
  payee(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const prepares = await this.reads(tx);
      const who = await this.find(tx, id);
      const { rows: sales } = await tx.query(
        `SELECT line_id, invoice_id, invoice, sold_on::text AS sold_on, description, consignment_id, agreement, price_minor, discount_minor, base_minor, share_bps, share_minor, amount_minor,
                price_minor - discount_minor - share_minor AS gallery_minor, due_on::text AS due_on, pay_by::text AS pay_by, held_reason, state
           FROM consigned_sales WHERE payee_id = $1 AND state NOT IN ('settled','cancelled') ORDER BY state <> 'reversal', due_on NULLS LAST, line_id`,
        [id],
      );
      const { rows: payouts } = await tx.query(`SELECT id, number, net_minor, status, prepared_at, paid_on::text AS paid_on FROM payouts WHERE ${SAME("coalesce(artist_id, contact_id)")} ORDER BY id DESC LIMIT 100`, [id]);
      const asked = (await tx.query("SELECT p.id, p.payload ->> 'account_id' AS account_id, u.display_name AS by FROM approvals p JOIN users u ON u.id = p.requested_by WHERE p.action = 'bank_details' AND p.entity_id = $1 AND p.status = 'pending' AND p.expires_at > now()", [id])).rows[0];
      const current = await this.account(tx, id);
      return {
        id, name: who.name, kind: who.kind, sales, payouts, prepares,
        due_minor: sales.filter((s) => ["due", "reversal"].includes(s.state)).reduce((n, s) => n + s.amount_minor, 0),
        account: current && (await this.shown(tx, current)),
        proposed: asked ? { ...(await this.shown(tx, asked.account_id)), by: asked.by } : null,
      };
    });
  }

  /** Held for dispute, or not any more. */
  hold(actor: Actor, lineId: string, reason: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.payout.prepare");
      const line = (await tx.query("SELECT invoice_id, state FROM consigned_sales WHERE line_id = $1", [lineId])).rows[0];
      if (!line) throw NOT_FOUND;
      if (["settled", "cancelled", "reversal"].includes(line.state)) throw new Problem(409, "closed", "This sale is settled");
      await tx.query(
        `INSERT INTO payout_lines (line_id, tenant_id, held_reason, held_by, held_at) VALUES ($1, app_tenant(), $2, CASE WHEN $2::text IS NOT NULL THEN app_user() END, CASE WHEN $2::text IS NOT NULL THEN now() END)
         ON CONFLICT (line_id) DO UPDATE SET held_reason = EXCLUDED.held_reason, held_by = EXCLUDED.held_by, held_at = EXCLUDED.held_at`,
        [lineId, reason],
      );
      await audit(tx, reason ? "payout.hold" : "payout.unhold", "invoice", line.invoice_id, { line_id: lineId, reason });
      return { id: lineId };
    });
  }

  prepare(actor: Actor, p: NewPayout) {
    return refusing(() =>
      this.db.tx(actor, async (tx) => {
        await requirePermission(tx, "finance.payout.prepare");
        const who = await this.find(tx, p.payee_id);
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('payout:' || $1, 0))", [p.payee_id]);
        const share = (await tx.query<{ n: number }>("SELECT coalesce(sum(amount_minor), 0)::bigint AS n FROM consigned_sales WHERE payee_id = $1 AND state IN ('due','reversal')", [p.payee_id])).rows[0]!.n;
        if (share !== p.due_minor) throw new Problem(409, "totals_changed", "What is due has changed", "Reload, check the sales and prepare it again");
        const adjust = p.adjustments.reduce((n, a) => n + a.amount_minor, 0);
        const tds = (await tx.query<{ n: number }>("SELECT share_of(greatest($1::bigint, 0), $2) AS n", [share, p.tds_bps])).rows[0]!.n;
        if (share + adjust - tds <= 0) throw new Problem(422, "nothing_to_pay", "There is nothing to pay", "Deductions and sales given back are as much as what is due, so they wait for the next sale");

        const id = uuidv7();
        const gallery = (await tx.query("SELECT coalesce(t.legal_name, t.name) AS name, l.address, l.gstin FROM tenants t LEFT JOIN locations l ON l.kind = 'gallery' WHERE t.id = app_tenant() ORDER BY l.gstin IS NULL, l.id LIMIT 1")).rows[0];
        const number = await nextNumber(tx, null, financialYear(today()), "payout");
        await tx.query(
          `INSERT INTO payouts (id, tenant_id, number, artist_id, contact_id, payee_name, payee_address, payee_email, gallery_name, gallery_address, gstin, account_id, share_minor, adjust_minor, tds_bps, tds_section, tds_minor, prepared_by)
           VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, app_user())`,
          [id, number, who.kind === "artist" ? who.id : null, who.kind === "contact" ? who.id : null, who.legal_name, who.address, who.email, gallery.name, gallery.address, gallery.gstin,
           await this.account(tx, p.payee_id), share, adjust, p.tds_bps, p.tds_section, tds],
        );
        const { rowCount } = await tx.query(
          `INSERT INTO payout_items (tenant_id, payout_id, position, kind, line_id, description, invoice, sold_on, agreement, price_minor, discount_minor, base_minor, share_bps, amount_minor)
           SELECT app_tenant(), $1, row_number() OVER (ORDER BY state = 'reversal', sold_on, line_id), CASE state WHEN 'due' THEN 'sale' ELSE 'reversal' END, line_id, description, invoice, sold_on, agreement,
                  price_minor, discount_minor, base_minor, share_bps, amount_minor
             FROM consigned_sales WHERE payee_id = $2 AND state IN ('due','reversal')`,
          [id, p.payee_id],
        );
        for (const [i, a] of p.adjustments.entries()) {
          await tx.query("INSERT INTO payout_items (tenant_id, payout_id, position, kind, description, amount_minor) VALUES (app_tenant(), $1, $2, 'adjustment', $3, $4)", [id, rowCount! + 1 + i, a.description, a.amount_minor]);
        }
        await audit(tx, "payout.prepare", "payout", id, { number, share_minor: share, adjust_minor: adjust, tds_minor: tds });
        await this.ask(tx, id);
        return { id, number };
      }),
    );
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const prepares = await this.reads(tx);
      const { rows } = await tx.query(
        `SELECT p.*, p.paid_on::text AS paid_on, b.display_name AS prepared_by, r.display_name AS released_by, coalesce(p.artist_id, c.merged_into, c.id) AS payee_id, p.prepared_by = app_user() AS mine
           FROM payouts p JOIN users b ON b.id = p.prepared_by LEFT JOIN users r ON r.id = p.released_by LEFT JOIN contacts c ON c.id = p.contact_id WHERE p.id = $1`,
        [id],
      );
      const p = rows[0];
      if (!p) throw NOT_FOUND;
      const items = await tx.query("SELECT position, kind, description, invoice, sold_on::text AS sold_on, agreement, price_minor, discount_minor, base_minor, share_bps, amount_minor FROM payout_items WHERE payout_id = $1 ORDER BY position", [id]);
      const asked = await tx.query(
        `SELECT p.status = 'pending' AND p.expires_at > now() AS waiting, p.status, p.decision_note AS note, d.display_name AS by FROM approvals p LEFT JOIN users d ON d.id = p.decided_by
          WHERE p.action = 'payout' AND p.entity_id = $1 ORDER BY p.requested_at DESC LIMIT 1`,
        [id],
      );
      const { tenant_id: _, artist_id: __, contact_id: ___, account_id, ...rest } = p;
      return { ...rest, items: items.rows, approval: asked.rows[0], prepares, account: account_id && (await this.shown(tx, account_id)) };
    });
  }

  /** Asks for the release again, after a rejection or when nobody answered in time. */
  askAgain(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.payout.prepare");
      const p = await this.lock(tx, id);
      if (p.status !== "prepared") throw new Problem(409, "not_waiting", "This statement does not wait for approval");
      // Whoever asks cannot approve; if someone else asked, the preparer could.
      if (p.prepared_by !== actor.userId) throw new Problem(403, "forbidden", "Only the person who prepared it can ask again");
      await this.ask(tx, id);
      return { id };
    });
  }

  /** The approval's action: §6.7 payout release. */
  releaseIn(tx: Tx, id: string) {
    return refusing(async () => {
      await requirePermission(tx, "finance.payout.release");
      const p = await this.lock(tx, id);
      if (p.status !== "prepared") throw new Problem(409, "statement_is_fixed", ...REFUSED.statement_is_fixed!);
      if ((await this.account(tx, p.payee_id)) !== p.account_id) throw new Problem(409, "account_changed", "The bank details have changed since", "Cancel this statement and prepare a new one");
      await tx.query("UPDATE payouts SET status = 'released', released_by = app_user(), released_at = now() WHERE id = $1", [id]);
      await audit(tx, "payout.release", "payout", id, { net_minor: p.net_minor });
    });
  }

  /** The money left the bank: the statement is final, the ledger gets it and the payee is told. */
  paid(actor: Actor, id: string, money: { method: (typeof PAY_METHODS)[number]; day: string; reference: string }) {
    return refusing(() =>
      this.db.tx(actor, async (tx) => {
        await requirePermission(tx, "finance.payout.prepare");
        const p = await this.lock(tx, id);
        if (p.status !== "released") throw new Problem(409, "not_released", p.status === "paid" ? "This payment is already recorded" : "This payout is not released");
        if (!p.account_id && money.method !== "cheque") throw new Problem(422, "no_account", "There are no approved bank details on this statement", "Pay by cheque, or cancel it, add the bank details and prepare a new one");
        await tx.query("UPDATE payouts SET status = 'paid', paid_on = $2, method = $3, reference = $4 WHERE id = $1", [id, money.day, money.method, money.reference]);
        await post(tx, "payout", id, money.day, { artist_share: p.share_minor + p.adjust_minor, tds_payable: -p.tds_minor, bank: -p.net_minor });
        await emit(tx, "payout.paid", id);
        await audit(tx, "payout.paid", "payout", id, { ...money, net_minor: p.net_minor });
        return { id };
      }),
    );
  }

  cancel(actor: Actor, id: string, reason: string) {
    return refusing(() =>
      this.db.tx(actor, async (tx) => {
        await this.reads(tx);
        const p = await this.lock(tx, id);
        await tx.query("UPDATE payouts SET status = 'cancelled', cancelled_reason = $2 WHERE id = $1", [id, reason]);
        await tx.query("UPDATE approvals SET status = 'cancelled' WHERE action = 'payout' AND entity_id = $1 AND status = 'pending'", [id]);
        await audit(tx, "payout.cancel", "payout", id, { reason, was: p.status });
        return { id };
      }),
    );
  }

  // --- bank details --------------------------------------------------------------------------------------------

  /** §6.7: finance asks, the owner approves, always with a fresh sign-in. Until then the old details stay. */
  proposeAccount(actor: Actor, payeeId: string, b: BankDetails) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.payout.prepare");
      const who = await this.find(tx, payeeId);
      const id = uuidv7();
      await tx.query(
        `INSERT INTO payout_accounts (id, tenant_id, artist_id, contact_id, holder_name, number_enc, number_last4, ifsc, pan_enc, created_by) VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8, app_user())`,
        [id, who.kind === "artist" ? who.id : null, who.kind === "contact" ? who.id : null, b.holder_name, seal(config.fieldKey, actor.tenantId!, b.number), b.number.slice(-4), b.ifsc,
         b.pan && seal(config.fieldKey, actor.tenantId!, b.pan)],
      );
      await openRequest(tx, {
        action: "bank_details", entityId: payeeId, payload: { account_id: id }, reason: b.reason,
        summary: `Pay ${who.name} into the account of ${b.holder_name} ending ${b.number.slice(-4)}, ${b.ifsc}`,
      });
      return { id };
    });
  }

  async approveAccountIn(tx: Tx, accountId: string) {
    await requirePermission(tx, "finance.bank.approve");
    const { rowCount } = await tx.query("UPDATE payout_accounts SET approved_by = app_user(), approved_at = now() WHERE id = $1 AND approved_at IS NULL", [accountId]);
    if (!rowCount) throw NOT_FOUND;
    await audit(tx, "payout.bank_details", "payout_account", accountId);
  }

  // --- jobs ----------------------------------------------------------------------------------------------------

  /** Tells the gallery about sales that fell due, once each. */
  async announce(): Promise<void> {
    const found = await this.db.tx({}, async (tx) => (await tx.query<{ tenant_id: string; payee_id: string; line_ids: string[] }>("SELECT * FROM newly_due_payouts()")).rows);
    for (const d of found) {
      await this.db.tx({ tenantId: d.tenant_id }, async (tx) => {
        const { rowCount } = await tx.query(
          "INSERT INTO payout_lines (line_id, tenant_id, notified_at) SELECT l, app_tenant(), now() FROM unnest($1::uuid[]) l ON CONFLICT (line_id) DO UPDATE SET notified_at = now() WHERE payout_lines.notified_at IS NULL",
          [d.line_ids],
        );
        if (rowCount) await emit(tx, "payout.due", d.payee_id);
      });
    }
  }

  // --- helpers -------------------------------------------------------------------------------------------------

  /** Whoever prepares or releases payouts. True when they prepare. */
  private async reads(tx: Tx): Promise<boolean> {
    const prepares = await hasPermission(tx, "finance.payout.prepare");
    if (!prepares) await requirePermission(tx, "finance.payout.release");
    return prepares;
  }

  /** An artist or a contact, with the name and address of their latest signed agreement. */
  private async find(tx: Tx, id: string): Promise<{ id: string; kind: "artist" | "contact"; name: string; legal_name: string; address: string | null; email: string | null }> {
    const { rows } = await tx.query(
      `SELECT w.id, w.kind, w.name, coalesce(g.party_name, w.name) AS legal_name, g.party_address AS address, coalesce(g.party_email, w.email) AS email
         FROM (SELECT id, 'artist' AS kind, name, NULL::text AS email FROM artists WHERE id = $1 UNION ALL SELECT id, 'contact', full_name, email FROM contacts WHERE id = $1 AND merged_into IS NULL) w
         LEFT JOIN LATERAL (SELECT party_name, party_address, party_email FROM consignments WHERE ${SAME("coalesce(artist_id, contact_id)")} AND signed_at IS NOT NULL ORDER BY signed_at DESC LIMIT 1) g ON true`,
      [id],
    );
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  private async account(tx: Tx, payeeId: string): Promise<string | null> {
    return (await tx.query(`SELECT id FROM payout_accounts WHERE ${SAME("coalesce(artist_id, contact_id)")} AND approved_at IS NOT NULL ORDER BY approved_at DESC, id DESC LIMIT 1`, [payeeId])).rows[0]?.id ?? null;
  }

  /** In full: the person who makes the transfer needs the number, and the one who approves it has to compare it. */
  private async shown(tx: Tx, accountId: string) {
    const a = (await tx.query("SELECT id, tenant_id, holder_name, number_enc, ifsc, pan_enc, approved_at FROM payout_accounts WHERE id = $1", [accountId])).rows[0];
    return { id: a.id, holder_name: a.holder_name, number: open(config.fieldKey, a.tenant_id, a.number_enc), ifsc: a.ifsc, pan: a.pan_enc && open(config.fieldKey, a.tenant_id, a.pan_enc), approved_at: a.approved_at };
  }

  private async lock(tx: Tx, id: string) {
    const p = (await tx.query("SELECT p.*, coalesce(p.artist_id, (SELECT coalesce(merged_into, id) FROM contacts WHERE id = p.contact_id)) AS payee_id FROM payouts p WHERE p.id = $1 FOR UPDATE OF p", [id])).rows[0];
    if (!p) throw NOT_FOUND;
    return p;
  }

  private async ask(tx: Tx, id: string) {
    const p = (await tx.query("SELECT number, payee_name, net_minor FROM payouts WHERE id = $1", [id])).rows[0];
    const amount = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(p.net_minor / 100);
    await openRequest(tx, { action: "payout", entityId: id, payload: {}, reason: `Statement ${p.number}`, summary: `Pay ${p.payee_name} ${amount}` });
  }
}
