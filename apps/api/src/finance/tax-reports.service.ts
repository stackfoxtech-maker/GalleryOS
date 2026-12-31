import { Injectable } from "@nestjs/common";
import { hasPermission, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { zip } from "../common/zip.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { gstr1, hsnSummary, series, tally, zoho, type Doc, type Entry } from "./returns.js";
import { today } from "./tax.js";

export const EXPORTS = ["gstr1", "tally", "zoho"] as const;
export type TaxExport = (typeof EXPORTS)[number];

const TAXES = ["taxable_minor", "cgst_minor", "sgst_minor", "igst_minor"] as const;
/** `gst_value_minor` is what the return takes as taxable value; `taxable_minor`, the price, is what the ledger has as sales. */
type Totals = Record<(typeof TAXES)[number] | "gst_value_minor", number> & { count: number };
const NAMES = { tax_invoice: "invoices", credit_note: "credit notes" };

/**
 * S-FIN-03: a month's sales for the accountant, checked against the ledger.
 * A credit note counts in the month it was issued in, as the return wants it.
 * shortcut: made on request while the person waits; run it as a job when a month has thousands of documents.
 */
@Injectable()
export class TaxReportsService {
  constructor(private readonly db: Db) {}

  /** `gstin` null: the gallery's first one, or documents without a GSTIN when it has none. */
  month(actor: Actor, month: string, gstin: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.ledger.read"); // the whole books: owner, director, finance, accountant
      const gstins = await this.gstins(tx);
      const chosen = gstin ?? gstins[0] ?? null;
      const docs = await this.documents(tx, month, chosen);
      const ledger = await this.ledger(tx, month, chosen);
      const totals = { invoices: sum(docs, "tax_invoice"), credit_notes: sum(docs, "credit_note") };
      const lock = (await tx.query("SELECT u.display_name AS by, p.locked_at AS at FROM tax_periods p JOIN users u ON u.id = p.locked_by WHERE p.month >= $1 ORDER BY p.month LIMIT 1", [`${month}-01`])).rows[0] ?? null;
      const matches = agree(totals, ledger);
      return {
        month, gstin: chosen, gstins, totals, ledger, matches, lock,
        over: month < today().slice(0, 7),
        can_lock: await hasPermission(tx, "finance.tax.configure"),
        hsn: hsnSummary(docs),
        credit_notes: docs.filter((d) => d.kind === "credit_note").map((d) => ({ id: d.id, number: d.number, day: d.day, buyer_name: d.buyer_name, total_minor: d.total_minor, invoice: d.reference?.number })),
        checks: await this.checks(tx, month, docs, gstins, matches),
      };
    });
  }

  file(actor: Actor, kind: TaxExport, month: string, gstin: string | null): Promise<{ name: string; body: Buffer }> {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.ledger.read");
      let files: Record<string, string>;
      if (kind === "gstr1") {
        if (!gstin) throw new Problem(400, "invalid_request", "The request is not valid", "GSTR-1 is for one GSTIN");
        const docs = await this.documents(tx, month, gstin);
        if (!agree({ invoices: sum(docs, "tax_invoice"), credit_notes: sum(docs, "credit_note") }, await this.ledger(tx, month, gstin))) throw mismatch;
        const limit = (await tx.query<{ v: number }>("SELECT value_minor AS v FROM legal_limits WHERE code = 'b2cl_above' AND effective_from <= $1 ORDER BY effective_from DESC LIMIT 1", [`${month}-01`])).rows[0]!.v;
        files = gstr1(docs, limit);
      } else if (kind === "zoho") files = zoho(await this.documents(tx, month));
      else files = tally(await this.entries(tx, month));
      await audit(tx, "export.tax", "tenant", actor.tenantId!, { kind, month, gstin: kind === "gstr1" ? gstin : null });
      return { name: `${kind}-${month}${kind === "gstr1" ? `-${gstin}` : ""}.zip`, body: zip(files) };
    });
  }

  /** After filing. What still happens to the month counts in the next one (books_open_from). */
  lock(actor: Actor, month: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.tax.configure");
      if (month >= today().slice(0, 7)) throw new Problem(409, "month_not_over", "This month is not over yet");
      for (const gstin of [...(await this.gstins(tx)), null]) {
        const docs = await this.documents(tx, month, gstin);
        if (!agree({ invoices: sum(docs, "tax_invoice"), credit_notes: sum(docs, "credit_note") }, await this.ledger(tx, month, gstin))) throw mismatch;
      }
      const { rowCount } = await tx.query("INSERT INTO tax_periods (tenant_id, month, locked_by) SELECT app_tenant(), $1, app_user() WHERE books_open_from(app_tenant()) <= $1::date ON CONFLICT DO NOTHING", [`${month}-01`]);
      if (!rowCount) throw new Problem(409, "locked", "This month is already locked");
      await audit(tx, "tax_period.lock", "tenant", actor.tenantId!, { month });
      return { month };
    });
  }

  // --- helpers ---------------------------------------------------------------------------------------------------

  /** Those in use and those that documents were issued under. */
  private async gstins(tx: Tx): Promise<string[]> {
    const { rows } = await tx.query<{ gstin: string }>(
      `SELECT gstin FROM (SELECT gstin, true AS now FROM locations WHERE kind = 'gallery' UNION ALL SELECT gstin, false FROM invoices WHERE status <> 'draft') x WHERE gstin IS NOT NULL GROUP BY 1 ORDER BY bool_or(now) DESC, 1`,
    );
    return rows.map((r) => r.gstin);
  }

  /** Issued tax invoices and credit notes of a month in India; without `gstin`, of every one. */
  private async documents(tx: Tx, month: string, gstin?: string | null): Promise<Doc[]> {
    const { rows } = await tx.query<Doc>(
      `SELECT i.id, i.kind, i.number, (i.issued_at AT TIME ZONE 'Asia/Kolkata')::date::text AS day, i.supply_type, i.gstin, i.buyer_name, i.buyer_gstin, i.place_of_supply, i.lut_number, i.total_minor, i.due_on::text AS due_on,
              CASE WHEN r.id IS NOT NULL THEN json_build_object('number', r.number, 'day', (r.issued_at AT TIME ZONE 'Asia/Kolkata')::date, 'total_minor', r.total_minor) END AS reference,
              (SELECT json_agg(json_build_object('description', l.description, 'hsn', l.hsn, 'qty', l.qty, 'unit_minor', l.unit_minor, 'discount_minor', l.discount_minor, 'tax_rate_bps', l.tax_rate_bps,
                                                 'taxable_minor', l.taxable_minor, 'gst_value_minor', gst_value(l.taxable_minor, l.purchase_minor), 'purchase_minor', l.purchase_minor, 'cgst_minor', l.cgst_minor, 'sgst_minor', l.sgst_minor, 'igst_minor', l.igst_minor) ORDER BY l.position) FROM invoice_lines l WHERE l.invoice_id = i.id) AS lines
         FROM invoices i LEFT JOIN invoices r ON r.id = i.reference_id
        WHERE i.kind IN ('tax_invoice','credit_note') AND i.status <> 'draft' AND ($2 OR i.gstin IS NOT DISTINCT FROM $3)
          AND i.issued_at >= $1::date::timestamp AT TIME ZONE 'Asia/Kolkata' AND i.issued_at < ($1::date + interval '1 month') AT TIME ZONE 'Asia/Kolkata'
        ORDER BY i.issued_at, i.id`,
      [`${month}-01`, gstin === undefined, gstin ?? null],
    );
    return rows;
  }

  private async ledger(tx: Tx, month: string, gstin: string | null) {
    const { rows } = await tx.query<{ taxable_minor: number; cgst_minor: number; sgst_minor: number; igst_minor: number }>(
      `SELECT ${[["sales", "taxable"], ["cgst", "cgst"], ["sgst", "sgst"], ["igst", "igst"]].map(([a, name]) => `coalesce(sum(e.credit_minor - e.debit_minor) FILTER (WHERE e.account = '${a}'), 0)::bigint AS ${name}_minor`).join(", ")}
         FROM ledger_entries e JOIN invoices i ON i.id = e.source_id WHERE e.source = 'invoice' AND i.gstin IS NOT DISTINCT FROM $2 AND e.entry_on >= $1::date AND e.entry_on < $1::date + interval '1 month'`,
      [`${month}-01`, gstin],
    );
    return rows[0]!;
  }

  private async entries(tx: Tx, month: string): Promise<Entry[]> {
    const { rows } = await tx.query<Entry>(
      `SELECT e.journal_id, e.source, e.account, e.debit_minor - e.credit_minor AS amount_minor, e.entry_on::text AS day, coalesce(p.receipt_number, o.number, i.number, s.settlement_ref) AS number,
              coalesce(o.payee_name, i.buyer_name, 'Razorpay ' || s.provider_ref) AS party, coalesce(i.kind = 'credit_note', false) AS credit_note
         FROM ledger_entries e LEFT JOIN refunds r ON e.source = 'refund' AND r.id = e.source_id LEFT JOIN payments p ON p.id = CASE e.source WHEN 'payment' THEN e.source_id ELSE r.payment_id END
         LEFT JOIN payouts o ON e.source = 'payout' AND o.id = e.source_id LEFT JOIN provider_items s ON e.source = 'settlement' AND s.id = e.source_id LEFT JOIN invoices i ON i.id = CASE e.source WHEN 'invoice' THEN e.source_id ELSE p.invoice_id END
        WHERE e.entry_on >= $1::date AND e.entry_on < $1::date + interval '1 month' ORDER BY e.entry_on, e.journal_id, e.debit_minor = 0, e.id`,
      [`${month}-01`],
    );
    return rows;
  }

  /** What to look at before filing, each with where to put it right. */
  private async checks(tx: Tx, month: string, docs: Doc[], gstins: string[], matches: boolean): Promise<{ text: string; href?: string }[]> {
    const found: { text: string; href?: string }[] = [];
    const from = `${month}-01`;
    if (!matches) found.push({ text: "The documents and the ledger do not add up to the same totals. Do not file: tell Gallery OS support." });
    for (const s of series(docs)) if (s.gap) found.push({ text: `A number is missing between ${s.from} and ${s.to} in the ${NAMES[s.kind]}` });
    const bare = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM invoices WHERE kind = 'tax_invoice' AND status <> 'draft' AND gstin IS NULL AND issued_at >= $1::date::timestamp AT TIME ZONE 'Asia/Kolkata' AND issued_at < ($1::date + interval '1 month') AT TIME ZONE 'Asia/Kolkata'",
      [from],
    );
    if (gstins.length && bare.rows[0]!.n) found.push({ text: `Invoices issued without a GSTIN, so in no return: ${bare.rows[0]!.n}`, href: "/app/settings" });
    for (const d of docs) {
      const href = `/app/invoices/${d.id}`;
      if (d.lines.some((l) => !l.hsn)) found.push({ text: `${d.number} has a line without an HSN`, href });
      if (d.supply_type === "export" && d.kind === "tax_invoice") found.push({ text: `${d.number} is an export: add its port code and shipping bill to the exp sheet`, href });
    }
    const margin = docs.filter((d) => d.lines.some((l) => l.purchase_minor !== null)).length;
    if (margin) found.push({ text: `Documents under the margin scheme: ${margin}. Keep the purchase papers, and check their GST if you import them into Zoho Books` });
    const flagged = await tx.query("SELECT i.id, i.number FROM compliance_flags f JOIN invoices i ON i.id = f.invoice_id WHERE f.status = 'open' AND i.id = ANY ($1::uuid[]) ORDER BY i.number", [docs.map((d) => d.id)]);
    for (const f of flagged.rows) found.push({ text: `${f.number} is a resale: check whether the artist is owed a resale share`, href: `/app/invoices/${f.id}` });
    const drafts = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM invoices WHERE kind = 'tax_invoice' AND status = 'draft' AND created_at < ($1::date + interval '1 month') AT TIME ZONE 'Asia/Kolkata'", [from]);
    if (drafts.rows[0]!.n) found.push({ text: `Draft invoices from this month or before, not in any return: ${drafts.rows[0]!.n}`, href: "/app/invoices?kind=tax_invoice&status=draft" });
    return found;
  }
}

const mismatch = new Problem(409, "totals_differ", "The documents and the ledger do not add up to the same totals", "Do not file this month. Tell Gallery OS support");

function sum(docs: Doc[], kind: Doc["kind"]): Totals {
  const of = docs.filter((d) => d.kind === kind);
  const total = { count: of.length } as Totals;
  for (const key of [...TAXES, "gst_value_minor"] as const) total[key] = of.reduce((n, d) => n + d.lines.reduce((m, l) => m + l[key], 0), 0);
  return total;
}

const agree = (t: { invoices: Totals; credit_notes: Totals }, ledger: Record<(typeof TAXES)[number], number>) => TAXES.every((key) => t.invoices[key] - t.credit_notes[key] === ledger[key]);
