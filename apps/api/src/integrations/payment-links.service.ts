import { Injectable } from "@nestjs/common";
import { ownOnly, requirePermission, unlimited } from "../access/access.js";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { open } from "../common/secret-box.js";
import { config } from "../config.js";
import { VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { requireFlag } from "../system/flags.js";
import { post } from "../finance/ledger.js";
import { today } from "../finance/tax.js";
import { PaymentsService } from "../sales/payments.service.js";
import { ConnectionsService, NOT_CONNECTED, type Connection } from "./connections.service.js";
import { indianDay, ProviderError, settlement, signed, type ProviderLink, type ProviderPayment, type ProviderRefund, type ReportItem } from "./razorpay.js";

export interface NewLink {
  invoice_id: string;
  amount_minor: number;
  days: number;
  email_buyer: boolean;
}
interface Link {
  id: string;
  invoice_id: string;
  provider_ref: string | null;
}

const LINK = "id, invoice_id, provider_ref, url, amount_minor, status, email_buyer, expires_at";
const REPORT_PAGE = 1000;

/**
 * S-SAL-04 payment links and S-SET-04 reconciliation. Razorpay's signed message is the truth that money came in (§29.2);
 * open links are asked about every hour in case a message is lost, and its settlement report is compared every day.
 * No database transaction stays open while Razorpay is asked.
 */
@Injectable()
export class PaymentLinksService {
  constructor(
    private readonly db: Db,
    private readonly connections: ConnectionsService,
    private readonly payments: PaymentsService,
  ) {}

  // --- links -----------------------------------------------------------------------------------------------------

  /** Whether links can be made, and the newest one of this invoice. */
  forInvoice(actor: Actor, invoiceId: string) {
    return this.db.tx(actor, async (tx) => {
      await this.invoice(tx, invoiceId);
      const to = await this.connections.current(tx);
      const link = (await tx.query(`SELECT ${LINK} FROM payment_links WHERE invoice_id = $1 AND status <> 'failed' ORDER BY id DESC LIMIT 1`, [invoiceId])).rows[0] ?? null;
      return { connected: Boolean(to), test: to?.keyId.startsWith("rzp_test") ?? false, link };
    });
  }

  async create(actor: Actor, input: NewLink) {
    const id = uuidv7();
    const { to, invoice } = await this.db.tx(actor, async (tx) => {
      const invoice = await this.invoice(tx, input.invoice_id, true);
      const to = await this.connections.current(tx);
      if (!to) throw NOT_CONNECTED;
      await requireFlag(tx, "payment_links");
      if (!["issued", "part_paid"].includes(invoice.status) || invoice.kind !== "tax_invoice") throw new Problem(409, "invoice_not_open", "This invoice takes no payments", "Only an issued invoice with money owed does");
      if (input.amount_minor > invoice.owed_minor) throw new Problem(409, "more_than_owed", "That is more than is owed", "Check the amount, or reload to see payments recorded since");
      const { rowCount } = await tx.query(
        `INSERT INTO payment_links (id, tenant_id, invoice_id, integration_id, amount_minor, email_buyer, expires_at, created_by)
         VALUES ($1, app_tenant(), $2, $3, $4, $5, now() + make_interval(days => $6), app_user()) ON CONFLICT (invoice_id) WHERE status IN ('creating','open') DO NOTHING`,
        [id, input.invoice_id, to.id, input.amount_minor, input.email_buyer, input.days],
      );
      if (!rowCount) throw new Problem(409, "link_exists", "This invoice already has a payment link", "Cancel it first to make another");
      await audit(tx, "payment_link.create", "invoice", input.invoice_id, { link_id: id, amount_minor: input.amount_minor });
      return { to, invoice };
    });
    try {
      const made = await this.connections.call<ProviderLink>(to, "POST", "/payment_links", {
        amount: input.amount_minor, currency: "INR", accept_partial: false, reference_id: id, description: `${invoice.number}, ${invoice.supplier_name}`.slice(0, 250),
        expire_by: Math.floor(Date.now() / 1000) + input.days * 86_400, notify: { sms: false, email: false }, reminder_enable: false, // we send our own email
      });
      await this.db.tx(actor, (tx) => this.opened(tx, id, made));
      return { id, url: made.short_url };
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      // Without an answer it may exist all the same: the job looks it up by its reference (settleCreating).
      if (e.status >= 400 && e.status < 500) await this.db.tx(actor, (tx) => tx.query("UPDATE payment_links SET status = 'failed' WHERE id = $1 AND status = 'creating'", [id]));
      throw new Problem(409, "link_refused", "Razorpay did not make the link", e.message);
    }
  }

  /** Asks Razorpay how a link stands, for someone who does not want to wait. */
  async check(actor: Actor, id: string) {
    const { to, link } = await this.usable(actor, id);
    return { status: await this.speaking(() => this.sync(to, link)) };
  }

  async cancel(actor: Actor, id: string) {
    const { to, link } = await this.usable(actor, id);
    const status = await this.speaking(() => this.close(to, link));
    if (status === "paid") throw new Problem(409, "already_paid", "This link is already paid", "Reload to see the payment");
    await this.db.tx(actor, (tx) => audit(tx, "payment_link.cancel", "invoice", link.invoice_id, { link_id: id }));
    return { status };
  }

  // --- messages from Razorpay ----------------------------------------------------------------------------------------

  async receive(integrationId: string, raw: Buffer, signature: string, eventId: string | null) {
    const from = (await this.db.tx({}, (tx) => tx.query<{ tenant_id: string; webhook_secret_enc: Buffer | null }>("SELECT * FROM webhook_connection($1)", [integrationId]))).rows[0];
    if (!from?.webhook_secret_enc) throw new Problem(404, "not_found", "Not found");
    const as: Actor = { tenantId: from.tenant_id };
    if (!signed(raw, open(config.fieldKey, from.tenant_id, from.webhook_secret_enc), signature)) {
      await this.db.tx(as, (tx) => tx.query("UPDATE integrations SET bad_signature_at = now() WHERE id = $1", [integrationId]));
      throw new Problem(401, "bad_signature", "The signature is wrong");
    }
    const message = JSON.parse(raw.toString("utf8")) as {
      event: string;
      payload: { payment?: { entity: ProviderPayment }; payment_link?: { entity: ProviderLink }; refund?: { entity: ProviderRefund } };
    };
    return this.db.tx(as, async (tx) => {
      // The row goes with the work: if that fails, the next delivery starts afresh; if two come at once, the second waits here and stops.
      const what = `Message ${String(message.event).slice(0, 60)}`;
      if (!(await this.connections.log(tx, integrationId, true, what, eventId))) return { repeated: true };
      await tx.query("UPDATE integrations SET last_event_at = now(), bad_signature_at = NULL WHERE id = $1", [integrationId]);
      const { payment, payment_link, refund } = message.payload;
      if (payment_link) {
        const link = (await tx.query<Link>(`SELECT ${LINK} FROM payment_links WHERE provider_ref = $1 OR (id::text = $2 AND provider_ref IS NULL)`, [payment_link.entity.id, payment_link.entity.reference_id])).rows[0];
        if (!link) await this.connections.log(tx, integrationId, true, "It was about a link that was not made here, so nothing was recorded");
        else {
          if (!link.provider_ref) await this.opened(tx, link.id, payment_link.entity); // the message overtook the answer
          if (payment && payment.entity.status === "captured") await this.paid(tx, link, payment.entity);
          await this.follow(tx, link.id, payment_link.entity.status);
        }
      } else if (refund && message.event === "refund.failed") {
        await this.refundTask(tx, integrationId, refund.entity, "refund_failed");
      } else if (refund && refund.entity.status === "processed") {
        await this.refunded(tx, integrationId, refund.entity);
      }
      return { repeated: false };
    });
  }

  // --- the job -----------------------------------------------------------------------------------------------------

  /** Every minute, each connected gallery: links that no longer fit, answers that were lost, and once a day the settlement report. */
  async work(stopped: () => boolean) {
    const { rows } = await this.db.tx({}, (tx) => tx.query<{ id: string; tenant_id: string }>("SELECT * FROM live_integrations()"));
    const failed: unknown[] = [];
    // shortcut: one gallery after another; run several at a time when a round takes longer than a few minutes.
    for (const { tenant_id } of rows) {
      if (stopped()) break;
      await this.reconcile(tenant_id, false).catch((e) => failed.push(e)); // one gallery's trouble does not stop the others
    }
    const ours = failed.find((e) => !(e instanceof ProviderError)); // theirs are in the gallery's own log
    if (ours) throw ours;
  }

  /** S-SET-04 "Check now". */
  async checkNow(actor: Actor) {
    await this.db.tx(actor, (tx) => requirePermission(tx, "settings.integration.manage"));
    await this.speaking(() => this.reconcile(actor.tenantId!, true));
    return {};
  }

  private async reconcile(tenantId: string, all: boolean) {
    const as: Actor = { tenantId };
    const { to, due, reportFrom } = await this.db.tx(as, async (tx) => {
      const to = await this.connections.current(tx);
      const { rows } = await tx.query<Link & { status: string; fits: boolean }>(
        `SELECT l.id, l.invoice_id, l.provider_ref, l.status, i.status IN ('issued','part_paid') AND l.amount_minor <= i.total_minor - invoice_paid(i.id) AS fits
           FROM payment_links l JOIN invoices i ON i.id = l.invoice_id
          WHERE l.integration_id = $1 AND ((l.status = 'creating' AND l.created_at < now() - interval '2 minutes')
             OR (l.status = 'open' AND ($2 OR l.checked_at < now() - interval '1 hour' OR i.status NOT IN ('issued','part_paid') OR l.amount_minor > i.total_minor - invoice_paid(i.id)))) ORDER BY l.id`,
        [to?.id ?? null, all],
      );
      // Again from three days back, because a settlement can appear late.
      const from = (await tx.query<{ day: string; due: boolean }>("SELECT greatest((connected_at AT TIME ZONE 'Asia/Kolkata')::date, reconciled_to - 2)::text AS day, coalesce(reconciled_to < $2::date - 1, true) AS due FROM integrations WHERE id = $1", [to?.id ?? null, today()])).rows[0];
      return { to, due: rows, reportFrom: from && (all || from.due) ? from.day : null };
    });
    if (!to) return;
    for (const link of due) {
      if (link.status === "creating") await this.settleCreating(to, link);
      else if (link.fits) await this.sync(to, link);
      else await this.close(to, link);
    }
    if (reportFrom) await this.settlements(to, reportFrom);
  }

  /** A link whose making got no answer: Razorpay knows it by our reference, or never made it. */
  private async settleCreating(to: Connection, link: Link) {
    const { payment_links: found } = await this.connections.call<{ payment_links: ProviderLink[] }>(to, "GET", `/payment_links?reference_id=${link.id}`);
    const made = found.find((l) => l.reference_id === link.id);
    await this.db.tx({ tenantId: to.tenantId }, async (tx) => {
      if (made) await this.opened(tx, link.id, made);
      else await tx.query("UPDATE payment_links SET status = 'failed' WHERE id = $1 AND status = 'creating'", [link.id]);
    });
  }

  /** Takes over how the link stands there, and the money when it was paid. */
  private async sync(to: Connection, link: Link): Promise<string> {
    const theirs = await this.connections.call<ProviderLink>(to, "GET", `/payment_links/${encodeURIComponent(link.provider_ref!)}`);
    const paid: ProviderPayment[] = [];
    if (theirs.status === "paid") for (const p of theirs.payments ?? []) paid.push(await this.connections.call<ProviderPayment>(to, "GET", `/payments/${encodeURIComponent(p.payment_id)}`));
    return this.db.tx({ tenantId: to.tenantId }, async (tx) => {
      for (const p of paid) if (["captured", "refunded"].includes(p.status) && (await this.paid(tx, link, p))) await this.connections.log(tx, to.id, true, "Found a payment whose message never came");
      await tx.query("UPDATE payment_links SET checked_at = now() WHERE id = $1", [link.id]);
      return this.follow(tx, link.id, theirs.status);
    });
  }

  private async close(to: Connection, link: Link): Promise<string> {
    try {
      await this.connections.call(to, "POST", `/payment_links/${encodeURIComponent(link.provider_ref!)}/cancel`);
    } catch (e) {
      if (!(e instanceof ProviderError) || e.status !== 400) throw e; // 400: paid or expired meanwhile, so see which
    }
    return this.sync(to, link);
  }

  private async settlements(to: Connection, from: string) {
    const as: Actor = { tenantId: to.tenantId };
    const now = today();
    for (let d = from; d <= now; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) {
      const [year, month, day] = d.split("-").map(Number);
      const items: ReportItem[] = [];
      for (let skip = 0; ; skip += REPORT_PAGE) {
        const page = await this.connections.call<{ items: ReportItem[] }>(to, "GET", `/settlements/recon/combined?year=${year}&month=${month}&day=${day}&count=${REPORT_PAGE}&skip=${skip}`);
        items.push(...page.items);
        if (page.items.length < REPORT_PAGE) break;
      }
      await this.db.tx(as, async (tx) => {
        for (const i of items) {
          if (!i.settled) continue;
          if (i.type === "refund" && i.payment_id) await this.refunded(tx, to.id, { id: i.entity_id, payment_id: i.payment_id, amount: i.amount, status: "processed", created_at: i.created_at });
          await tx.query(
            `INSERT INTO provider_items (id, tenant_id, integration_id, provider_ref, type, settlement_ref, amount_minor, credit_minor, debit_minor, tax_minor, day, note)
             VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (tenant_id, type, provider_ref) DO NOTHING`,
            [uuidv7(), to.id, i.entity_id, i.type, i.settlement_id, i.amount, i.credit, i.debit, i.tax ?? 0, i.settled_at ? indianDay(i.settled_at) : d, i.currency === "INR" ? null : `In ${i.currency}`],
          );
        }
        // Today is not over, so it is read again.
        await tx.query("UPDATE integrations SET reconciled_to = greatest(reconciled_to, least($2::date, $3::date - 1)) WHERE id = $1", [to.id, d, now]);
      });
    }
    await this.db.tx(as, (tx) => this.match(tx, to));
  }

  /** Settled lines that belong to a payment or refund here go into the books; the rest stay as tasks. */
  private async match(tx: Tx, to: Connection) {
    const { rows } = await tx.query<{ id: string; type: string; amount_minor: number; credit_minor: number; debit_minor: number; tax_minor: number; day: string }>(
      `SELECT s.id, s.type, s.amount_minor, s.credit_minor, s.debit_minor, s.tax_minor, s.day::text AS day FROM provider_items s
         LEFT JOIN payments p ON s.type = 'payment' AND p.provider = 'razorpay' AND p.provider_ref = s.provider_ref LEFT JOIN refunds r ON s.type = 'refund' AND r.provider_ref = s.provider_ref
        WHERE s.status = 'open' AND s.note IS NULL AND s.amount_minor = coalesce(p.amount_minor, r.amount_minor) FOR UPDATE OF s`,
    );
    for (const item of rows) {
      const amounts = settlement(item);
      if (!amounts) continue;
      await post(tx, "settlement", item.id, item.day, amounts);
      await tx.query("UPDATE provider_items SET status = 'matched' WHERE id = $1", [item.id]);
    }
    const open = (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM provider_items WHERE status = 'open'")).rows[0]!.n;
    if (rows.length || open) await this.connections.log(tx, to.id, !open, `Settlements checked: ${rows.length} matched${open ? `, ${open} to look at` : ""}`);
  }

  // --- tasks -------------------------------------------------------------------------------------------------------

  unmatched(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await this.wide(tx);
      return { items: (await tx.query("SELECT id, provider_ref, type, settlement_ref, amount_minor, credit_minor - debit_minor AS net_minor, day::text AS day, note FROM provider_items WHERE status = 'open' ORDER BY day, id LIMIT 200")).rows };
    });
  }

  resolve(actor: Actor, id: string, note: string) {
    return this.db.tx(actor, async (tx) => {
      await this.wide(tx);
      const { rowCount } = await tx.query("UPDATE provider_items SET status = 'resolved', note = $2, resolved_by = app_user() WHERE id = $1 AND status = 'open'", [id, note]);
      if (!rowCount) throw new Problem(404, "not_found", "Not found");
      await audit(tx, "provider_item.resolve", "provider_item", id, { note });
      return {};
    });
  }

  // --- disconnecting --------------------------------------------------------------------------------------------------

  /** Open links go first, or buyers could still pay into an account we no longer hear from. API keys can only be withdrawn in Razorpay itself. */
  async disconnect(actor: Actor) {
    requireFresh(actor);
    const { to, links } = await this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.integration.manage");
      const to = await this.connections.current(tx);
      if (!to) throw NOT_CONNECTED;
      return { to, links: (await tx.query<Link & { status: string }>("SELECT id, invoice_id, provider_ref, status FROM payment_links WHERE integration_id = $1 AND status IN ('creating','open')", [to.id])).rows };
    });
    let left = 0;
    for (const link of links) {
      try {
        if (link.status === "open") await this.close(to, link);
        else await this.settleCreating(to, link);
      } catch (e) {
        if (!(e instanceof ProviderError)) throw e;
        left++; // the keys may be refused already; that must not keep someone from disconnecting
      }
    }
    await this.db.tx(actor, async (tx) => {
      await tx.query("UPDATE payment_links SET status = 'failed' WHERE integration_id = $1 AND status IN ('creating','open')", [to.id]);
      await tx.query("UPDATE integrations SET disconnected_at = now(), secret_enc = NULL, webhook_secret_enc = NULL WHERE id = $1 AND disconnected_at IS NULL", [to.id]);
      await this.connections.log(tx, to.id, true, "Disconnected");
      await audit(tx, "integration.disconnect", "integration", to.id, { provider: "razorpay", links_left: left });
    });
    return { links_left: left };
  }

  // --- helpers -------------------------------------------------------------------------------------------------------

  private async opened(tx: Tx, id: string, made: ProviderLink) {
    const { rowCount } = await tx.query("UPDATE payment_links SET provider_ref = $2, url = $3, status = 'open' WHERE id = $1 AND status = 'creating'", [id, made.id, made.short_url]);
    if (rowCount && (await tx.query("SELECT 1 FROM payment_links WHERE id = $1 AND email_buyer", [id])).rowCount) await emit(tx, "payment_link.sent", id);
  }

  private async paid(tx: Tx, link: Link, p: ProviderPayment): Promise<boolean> {
    if (p.currency !== "INR") throw new Error(`${p.id} is in ${p.currency}`); // our links are in rupees
    return this.payments.paidOnline(tx, link.invoice_id, p);
  }

  /** Their status as ours. A closed link never opens again, whatever order messages come in. */
  private async follow(tx: Tx, id: string, theirs: string): Promise<string> {
    const status = ({ paid: "paid", cancelled: "cancelled", expired: "expired" } as Record<string, string>)[theirs];
    if (status) await tx.query("UPDATE payment_links SET status = $2 WHERE id = $1 AND status IN ('creating','open')", [id, status]);
    return (await tx.query<{ status: string }>("SELECT status FROM payment_links WHERE id = $1", [id])).rows[0]!.status;
  }

  private async refunded(tx: Tx, integrationId: string, r: ProviderRefund) {
    if ((await this.payments.refundedThere(tx, r)) === "too_much") await this.refundTask(tx, integrationId, r, "refund_extra");
  }

  private async refundTask(tx: Tx, integrationId: string, r: ProviderRefund, type: "refund_failed" | "refund_extra") {
    if (!(await tx.query("SELECT 1 FROM payments WHERE provider = 'razorpay' AND provider_ref = $1", [r.payment_id])).rowCount) return; // not one of ours
    await tx.query(
      `INSERT INTO provider_items (id, tenant_id, integration_id, provider_ref, type, amount_minor, day) VALUES ($1, app_tenant(), $2, $3, $6, $4, $5) ON CONFLICT (tenant_id, type, provider_ref) DO NOTHING`,
      [uuidv7(), integrationId, r.id, r.amount, today(), type],
    );
  }

  private async invoice(tx: Tx, id: string, lock = false) {
    await requirePermission(tx, "finance.payment.record");
    const { rows } = await tx.query<{ number: string; kind: string; status: string; supplier_name: string; owed_minor: number }>(
      `SELECT i.number, i.kind, i.status, i.supplier_name, i.total_minor - invoice_paid(i.id) AS owed_minor
         FROM invoices i JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) WHERE i.id = $1 AND ${VISIBLE("$2")} ${lock ? "FOR UPDATE OF i" : ""}`,
      [id, await ownOnly(tx, "finance.payment.record")],
    );
    if (!rows[0]) throw new Problem(404, "not_found", "Not found");
    return rows[0];
  }

  private usable(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const link = (await tx.query<Link & { status: string }>("SELECT id, invoice_id, provider_ref, status FROM payment_links WHERE id = $1", [id])).rows[0];
      if (!link) throw new Problem(404, "not_found", "Not found");
      await this.invoice(tx, link.invoice_id);
      const to = await this.connections.current(tx);
      if (!to) throw NOT_CONNECTED;
      if (link.status !== "open") throw new Problem(409, "link_closed", "This link is no longer open", "Reload to see how it stands");
      return { to, link };
    });
  }

  private async wide(tx: Tx) {
    await requirePermission(tx, "finance.payment.record");
    if (!(await unlimited(tx, "finance.payment.record"))) throw new Problem(403, "forbidden", "You do not have access to this");
  }

  /** A person is waiting, so Razorpay's refusal becomes a message. */
  private async speaking<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      throw e instanceof ProviderError ? new Problem(409, "provider_error", "Razorpay did not do that", e.message) : e;
    }
  }
}
