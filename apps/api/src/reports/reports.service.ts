import { Injectable } from "@nestjs/common";
import { beyondTeam, hasPermission, ownOnly, requirePermission, unlimited } from "../access/access.js";
import { invalid, Problem } from "../common/problem.js";
import { VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { today } from "../finance/tax.js";
import { SOLD } from "../sales/availability.js";
import { ENOUGH, group, sum, tableCsv, trend, type Cell, type Kind, type Table, type Trend } from "./shape.js";

export const REPORTS = ["sales", "payments", "receivables", "consignments", "artists", "stock", "enquiries", "views"] as const;
export type ReportKey = (typeof REPORTS)[number];

const ABOUT: Record<ReportKey, { title: string; about: string; dated: boolean; located: boolean }> = {
  sales: { title: "Sales", about: "What was sold, by month, artist and medium", dated: true, located: true },
  payments: { title: "Money received", about: "What buyers paid, by month and way of paying, less refunds", dated: true, located: true },
  receivables: { title: "Money owed by buyers", about: "Unpaid invoices and how late they are", dated: false, located: true },
  consignments: { title: "Money owed to artists", about: "Shares of sold consigned works that are not paid out yet", dated: false, located: true },
  artists: { title: "Artists", about: "Works, sales and enquiries of each artist", dated: true, located: true },
  stock: { title: "Age of the inventory", about: "How long unsold works have been here, and their value", dated: false, located: true },
  enquiries: { title: "Answers to enquiries", about: "How many enquiries came in and how fast they were answered", dated: true, located: false },
  views: { title: "Works viewed", about: "How often the public page of each work was opened, and what came of it", dated: true, located: false },
};

export interface Filter {
  from: string;
  to: string;
  location_id: string | null;
}
/** The filter as this person may use it: `own` limits them to their own contacts, and `location_id` to their location. */
interface Scope extends Filter {
  own: boolean;
}
interface Figure {
  label: string;
  value: Cell;
  kind: Kind;
}
interface Body {
  figures: Figure[];
  /** The same total from the ledger. */
  ledger: { label: string; minor: number; matches: boolean } | null;
  trend: Trend | null;
  tables: Table[];
  notes: string[];
}

const SHOWN = 100;
const DAY = (column: string) => `(${column} AT TIME ZONE 'Asia/Kolkata')::date`;
/** Documents this person may see: $1 own, $2 location. As in the invoice list. */
const DOCUMENTS = `invoices i JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) AND ${VISIBLE("$1")} AND ($2::uuid IS NULL OR i.location_id = $2)`;
const ENQUIRIES = `enquiries e LEFT JOIN contacts o ON o.id = e.contact_id LEFT JOIN contacts c ON c.id = coalesce(o.merged_into, o.id)`;
const cols = (...of: [string, Kind][]) => of.map(([label, kind]) => ({ label, kind }));
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const PAID_BY: Record<string, string> = { upi: "UPI", bank_transfer: "Bank transfer", card: "Card", netbanking: "Net banking", wallet: "Wallet", cheque: "Cheque", cash: "Cash" };
const NO_ARTIST = "Not a work in the inventory";

/**
 * S-RPT-01: ready answers to the questions a gallery asks every week. Money comes from the documents and is compared
 * with the ledger for the same filter.
 * shortcut: worked out from the live tables on each view; add monthly totals or a read replica (bible) when a gallery has tens of thousands of documents.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      const found = [];
      for (const key of REPORTS) if (await this.allowed(tx, key)) found.push({ key, ...ABOUT[key] });
      if (!found.length) await requirePermission(tx, "finance.report.read"); // refuses
      return { reports: found };
    });
  }

  get(actor: Actor, key: ReportKey, filter: Filter) {
    return this.db.tx(actor, async (tx) => {
      const { scope, ...body } = await this.report(tx, key, filter);
      return {
        key, ...ABOUT[key], from: scope.from, to: scope.to, today: today(), location_id: scope.location_id, own: scope.own,
        ...body, tables: body.tables.map((t) => ({ ...t, rows: t.rows.slice(0, SHOWN), count: t.rows.length })),
      };
    });
  }

  /** All rows of one of the tables. */
  csv(actor: Actor, key: ReportKey, filter: Filter, table: number) {
    return this.db.tx(actor, async (tx) => {
      const found = (await this.report(tx, key, filter)).tables[table];
      if (!found) invalid("This report has no such table");
      await audit(tx, "export.report", "tenant", actor.tenantId!, { report: key, table: found.title, from: filter.from, to: filter.to });
      return tableCsv(found);
    });
  }

  // --- who -------------------------------------------------------------------------------------------------------

  /** Each report also needs what its records need, so an accountant gets the finance ones only. */
  async allowed(tx: Tx, key: ReportKey): Promise<boolean> {
    if (key === "views" && (await hasPermission(tx, "presence.profile.write"))) return true; // marketing, who see no money
    if (!(await hasPermission(tx, "finance.report.read"))) return false;
    if (key === "consignments") return (await hasPermission(tx, "finance.ledger.read")) || (await beyondTeam(tx, "consignment.agreement.read")); // §6.6
    if (key === "enquiries") return hasPermission(tx, "crm.contact.read");
    if (key === "stock" || key === "artists" || key === "views") return hasPermission(tx, "inventory.work.read");
    return true;
  }

  /** One report, inside the caller's transaction. */
  async report(tx: Tx, key: ReportKey, filter: Filter): Promise<Body & { scope: Scope }> {
    if (!(await this.allowed(tx, key))) throw new Problem(403, "forbidden", "You do not have access to this");
    const scope: Scope = { ...filter, own: await ownOnly(tx, "finance.report.read") };
    if (!ABOUT[key].located) scope.location_id = null;
    else if (!(await unlimited(tx, "finance.report.read"))) {
      // MGR(location): someone placed at one location gets its figures and no other's.
      const own = (await tx.query<{ location_id: string | null }>("SELECT location_id FROM memberships WHERE user_id = app_user() AND tenant_id = app_tenant()")).rows[0]?.location_id;
      scope.location_id = own ?? scope.location_id;
    }
    return { ...(await this[key](tx, scope)), scope };
  }

  // --- reports ---------------------------------------------------------------------------------------------------

  private async sales(tx: Tx, s: Scope): Promise<Body> {
    const { rows: docs } = await tx.query<{ id: string; number: string; day: string; buyer: string; credit: boolean; net: number; tax: number }>(
      `SELECT i.id, i.number, ${DAY("i.issued_at")}::text AS day, i.buyer_name AS buyer, i.kind = 'credit_note' AS credit, i.taxable_minor * x.sign AS net, i.tax_minor * x.sign AS tax
         FROM ${DOCUMENTS} CROSS JOIN LATERAL (SELECT CASE i.kind WHEN 'credit_note' THEN -1 ELSE 1 END AS sign) x
        WHERE i.kind IN ('tax_invoice','credit_note') AND i.status <> 'draft' AND ${DAY("i.issued_at")} BETWEEN $3 AND $4 ORDER BY i.issued_at DESC, i.id DESC`,
      [s.own, s.location_id, s.from, s.to],
    );
    const lines = await this.soldLines(tx, s);
    const net = sum(docs, (d) => d.net);
    const ledger = (
      await tx.query<{ n: number }>(
        `SELECT coalesce(sum(l.credit_minor - l.debit_minor), 0)::bigint AS n FROM ledger_entries l JOIN ${DOCUMENTS} ON i.id = l.source_id
          WHERE l.source = 'invoice' AND l.account = 'sales' AND l.entry_on BETWEEN $3 AND $4`,
        [s.own, s.location_id, s.from, s.to],
      )
    ).rows[0]!.n;
    const by = (title: string, label: string, key: (l: (typeof lines)[number]) => string, href?: (l: (typeof lines)[number]) => string | undefined): Table => ({
      title,
      columns: cols([label, "text"], ["Sold", "count"], ["Before GST", "money"]),
      rows: [...group(lines, key)].map(([name, of]) => ({ href: href?.(of[0]!), cells: [name, sum(of, (l) => l.qty), sum(of, (l) => l.net)] as Cell[] })).sort((a, b) => Number(b.cells[2]) - Number(a.cells[2])),
    });
    return {
      figures: [
        { label: "Sales before GST", value: net, kind: "money" },
        { label: "GST", value: sum(docs, (d) => d.tax), kind: "money" },
        { label: "Invoices", value: docs.filter((d) => !d.credit).length, kind: "count" },
        { label: "Credit notes", value: docs.filter((d) => d.credit).length, kind: "count" },
      ],
      ledger: { label: "Sales before GST", minor: ledger, matches: ledger === net },
      trend: trend("Sales before GST by month", "money", s.from, s.to, docs.map((d) => ({ day: d.day, value: d.net }))),
      tables: [
        by("By artist", "Artist", (l) => l.artist ?? NO_ARTIST, (l) => (l.artist_id ? `/app/artists/${l.artist_id}` : undefined)),
        by("By medium", "Medium", (l) => (l.category ? capital(l.category) : NO_ARTIST)),
        {
          title: "Invoices and credit notes",
          columns: cols(["Number", "text"], ["Date", "day"], ["Buyer", "text"], ["Before GST", "money"], ["GST", "money"], ["Total", "money"]),
          rows: docs.map((d) => ({ href: `/app/invoices/${d.id}`, cells: [d.number, d.day, d.buyer, d.net, d.tax, d.net + d.tax] })),
        },
      ],
      notes: ["A sale counts on the day its invoice was issued. A credit note comes off on its own day."],
    };
  }

  private async payments(tx: Tx, s: Scope): Promise<Body> {
    // The day is the ledger's: a payment noted late, for a month already locked, counts in the first open one.
    const { rows } = await tx.query<{ id: string; number: string; day: string; invoice: string; buyer: string; method: string; amount: number }>(
      `SELECT x.id, x.number, l.entry_on::text AS day, i.number AS invoice, i.buyer_name AS buyer, x.method, x.amount
         FROM (SELECT p.id, p.id AS source_id, 'payment' AS source, p.invoice_id, p.receipt_number AS number, p.method, p.amount_minor AS amount FROM payments p WHERE p.status IN ('captured','refunded')
               UNION ALL SELECT p.id, r.id, 'refund', p.invoice_id, 'Refund of ' || p.receipt_number, r.method, -r.amount_minor FROM refunds r JOIN payments p ON p.id = r.payment_id) x
         JOIN ledger_entries l ON l.source = x.source AND l.source_id = x.source_id AND l.account = 'receivable'
         JOIN ${DOCUMENTS} ON i.id = x.invoice_id WHERE l.entry_on BETWEEN $3 AND $4 ORDER BY l.entry_on DESC, x.source_id DESC`,
      [s.own, s.location_id, s.from, s.to],
    );
    const ledger = (
      await tx.query<{ n: number }>(
        `SELECT coalesce(sum(l.debit_minor - l.credit_minor), 0)::bigint AS n
           FROM ledger_entries l LEFT JOIN refunds r ON l.source = 'refund' AND r.id = l.source_id JOIN payments p ON p.id = coalesce(r.payment_id, l.source_id)
           JOIN ${DOCUMENTS} ON i.id = p.invoice_id WHERE l.source IN ('payment','refund') AND l.account IN ('cash','bank','gateway') AND l.entry_on BETWEEN $3 AND $4`,
        [s.own, s.location_id, s.from, s.to],
      )
    ).rows[0]!.n;
    const total = sum(rows, (r) => r.amount);
    const back = -sum(rows.filter((r) => r.amount < 0), (r) => r.amount);
    return {
      figures: [
        { label: "Received, less refunds", value: total, kind: "money" },
        { label: "Payments", value: rows.filter((r) => r.amount > 0).length, kind: "count" },
        ...(back ? [{ label: "Given back", value: back, kind: "money" as const }] : []),
      ],
      ledger: { label: "Received, less refunds", minor: ledger, matches: ledger === total },
      trend: trend("Money received by month", "money", s.from, s.to, rows.map((r) => ({ day: r.day, value: r.amount }))),
      tables: [
        {
          title: "By way of paying",
          columns: cols(["Paid by", "text"], ["Payments", "count"], ["Received", "money"]),
          rows: [...group(rows, (r) => PAID_BY[r.method] ?? r.method)].map(([name, of]) => ({ cells: [name, of.filter((r) => r.amount > 0).length, sum(of, (r) => r.amount)] as Cell[] })).sort((a, b) => Number(b.cells[2]) - Number(a.cells[2])),
        },
        {
          title: "Payments and refunds",
          columns: cols(["Receipt", "text"], ["Date", "day"], ["Buyer", "text"], ["Invoice", "text"], ["Paid by", "text"], ["Amount", "money"]),
          rows: rows.map((r) => ({ href: `/app/payments/${r.id}`, cells: [r.number, r.day, r.buyer, r.invoice, PAID_BY[r.method] ?? r.method, r.amount] })),
        },
      ],
      notes: ["A payment written down after its month was locked counts in the first month that is still open."],
    };
  }

  private async receivables(tx: Tx, s: Scope): Promise<Body> {
    const { rows } = await tx.query<{ id: string; number: string; buyer: string; due_on: string; late: number; owed: number; parts: { late: number; owed: number }[] }>(
      `SELECT x.id, x.number, x.buyer, coalesce(p.due_on, x.due_on)::text AS due_on, coalesce($3::date - p.due_on, 0) AS late, x.owed, p.parts FROM (SELECT i.id, i.number, i.buyer_name AS buyer, i.due_on, CASE i.status WHEN 'cancelled' THEN 0 ELSE i.total_minor END - invoice_paid(i.id) AS owed
         FROM ${DOCUMENTS} WHERE i.kind = 'tax_invoice' AND i.status <> 'draft') x
        CROSS JOIN LATERAL (SELECT min(r.due_on) AS due_on, coalesce(jsonb_agg(jsonb_build_object('late', $3::date - r.due_on, 'owed', r.owed_minor)), '[]') AS parts FROM receivable_parts r WHERE r.invoice_id = x.id) p
        WHERE x.owed <> 0 ORDER BY 4 NULLS LAST, x.id`,
      [s.own, s.location_id, today()],
    );
    const owed = rows.filter((r) => r.owed > 0);
    const parts = owed.flatMap((r) => r.parts.map((p) => ({ ...p, id: r.id })));
    const total = sum(rows, (r) => r.owed);
    const ledger = (
      await tx.query<{ n: number }>(
        `SELECT coalesce(sum(l.debit_minor - l.credit_minor), 0)::bigint AS n
           FROM ledger_entries l LEFT JOIN refunds r ON l.source = 'refund' AND r.id = l.source_id
           LEFT JOIN payments p ON p.id = CASE l.source WHEN 'payment' THEN l.source_id WHEN 'refund' THEN r.payment_id END
           JOIN ${DOCUMENTS} ON i.id = CASE l.source WHEN 'invoice' THEN l.source_id ELSE p.invoice_id END WHERE l.account = 'receivable'`,
        [s.own, s.location_id],
      )
    ).rows[0]!.n;
    const ages: [string, (late: number) => boolean][] = [
      ["Not due yet", (n) => n <= 0], ["1 to 30 days late", (n) => n > 0 && n <= 30], ["31 to 60 days late", (n) => n > 30 && n <= 60], ["61 to 90 days late", (n) => n > 60 && n <= 90], ["Over 90 days late", (n) => n > 90],
    ];
    const back = rows.filter((r) => r.owed < 0);
    return {
      figures: [
        { label: "Owed by buyers", value: sum(owed, (r) => r.owed), kind: "money" },
        { label: "Of which late", value: sum(parts.filter((p) => p.late > 0), (p) => p.owed), kind: "money" },
        { label: "Unpaid invoices", value: owed.length, kind: "count" },
        ...(back.length ? [{ label: "To refund to buyers", value: -sum(back, (r) => r.owed), kind: "money" as const }] : []),
      ],
      ledger: { label: back.length ? "Owed, less what is to be refunded" : "Owed by buyers", minor: ledger, matches: ledger === total },
      trend: null,
      tables: [
        { title: "By age", columns: cols(["Age", "text"], ["Invoices", "count"], ["Owed", "money"]), rows: ages.map(([label, is]) => { const of = parts.filter((p) => is(p.late)); return { cells: [label, new Set(of.map((p) => p.id)).size, sum(of, (p) => p.owed)] }; }) },
        {
          title: "Invoices",
          columns: cols(["Number", "text"], ["Buyer", "text"], ["Due", "day"], ["Days late", "count"], ["Owed", "money"]),
          rows: rows.map((r) => ({ href: `/app/invoices/${r.id}`, cells: [r.number, r.buyer, r.due_on, Math.max(r.late, 0), r.owed] })),
        },
      ],
      notes: [
        "An invoice paid in parts can be in more than one age: each part counts from its own due date.",
        ...(back.length ? ["A minus amount is money already paid on an invoice that was credited. It is to be refunded."] : []),
      ],
    };
  }

  private async consignments(tx: Tx, s: Scope): Promise<Body> {
    const { rows } = await tx.query<{ payee_id: string; payee: string; invoice_id: string; invoice: string; description: string; pay_by: string | null; state: string; amount: number }>(
      `SELECT v.payee_id, coalesce(a.name, k.full_name) AS payee, v.invoice_id, v.invoice, v.description, v.pay_by::text AS pay_by, v.state, v.amount_minor AS amount
         FROM consigned_sales v JOIN ${DOCUMENTS} ON i.id = v.invoice_id LEFT JOIN artists a ON a.id = v.payee_id LEFT JOIN contacts k ON k.id = v.payee_id
        WHERE v.state NOT IN ('settled','cancelled') ORDER BY v.pay_by NULLS LAST, v.line_id`,
      [s.own, s.location_id],
    );
    const of = (from: typeof rows, ...states: string[]) => sum(from.filter((r) => states.includes(r.state)), (r) => r.amount);
    const opens = (await hasPermission(tx, "finance.payout.prepare")) || (await hasPermission(tx, "finance.payout.release"));
    const WORDS: Record<string, string> = { due: "Due", reversal: "Comes off: the buyer got the money back", unpaid: "Waits for the buyer to pay", window: "In the return period", held: "On hold", stated: "On a statement, not paid yet" };
    return {
      figures: [
        { label: "Owed to artists in all", value: sum(rows, (r) => r.amount), kind: "money" },
        { label: "Due now", value: of(rows, "due", "reversal", "stated"), kind: "money" },
        { label: "Later", value: of(rows, "unpaid", "window"), kind: "money" },
        { label: "On hold", value: of(rows, "held"), kind: "money" },
      ],
      ledger: null,
      trend: null,
      tables: [
        {
          title: "By artist or owner",
          columns: cols(["Name", "text"], ["Due now", "money"], ["Later", "money"], ["On hold", "money"], ["In all", "money"]),
          rows: [...group(rows, (r) => r.payee_id)].map(([id, from]) => ({
            href: opens ? `/app/payouts/to/${id}` : undefined,
            cells: [from[0]!.payee, of(from, "due", "reversal", "stated"), of(from, "unpaid", "window"), of(from, "held"), sum(from, (r) => r.amount)],
          })),
        },
        {
          title: "Sales",
          columns: cols(["Invoice", "text"], ["Name", "text"], ["Work", "text"], ["State", "text"], ["Pay by", "day"], ["Share", "money"]),
          rows: rows.map((r) => ({ href: `/app/invoices/${r.invoice_id}`, cells: [r.invoice, r.payee, r.description, WORDS[r.state] ?? r.state, r.pay_by, r.amount] })),
        },
      ],
      notes: ["These are shares before TDS. The ledger gets a share on the day it is paid, so it has no total to compare with here."],
    };
  }

  private async artists(tx: Tx, s: Scope): Promise<Body> {
    const [lines, stock] = [await this.soldLines(tx, s), await this.unsold(tx, s)];
    const asks = await hasPermission(tx, "crm.contact.read");
    const enquiries = asks
      ? (await tx.query<{ artist_id: string; n: number }>(
          `SELECT a.artist_id, count(*)::int AS n FROM ${ENQUIRIES} JOIN artworks a ON a.id = e.artwork_id WHERE ${VISIBLE("$1")} AND ${DAY("e.created_at")} BETWEEN $2 AND $3 GROUP BY 1`,
          [await ownOnly(tx, "crm.contact.read"), s.from, s.to],
        )).rows
      : [];
    const { rows: names } = await tx.query<{ id: string; name: string }>("SELECT id, name FROM artists ORDER BY name, id");
    const rows = names.map((a) => {
      const sold = lines.filter((l) => l.artist_id === a.id);
      const [copies, here] = [sum(sold, (l) => l.qty), sum(stock.filter((w) => w.artist_id === a.id), (w) => w.copies)];
      return { ...a, copies, here, net: sum(sold, (l) => l.net), lines: sold.length, asked: enquiries.find((e) => e.artist_id === a.id)?.n ?? 0 };
    });
    const other = lines.filter((l) => !l.artist_id);
    const active = rows.filter((r) => r.lines || r.here || r.asked).sort((a, b) => b.net - a.net || b.asked - a.asked);
    return {
      figures: [
        { label: "Artists", value: active.length, kind: "count" },
        { label: "Works sold", value: sum(rows, (r) => r.copies), kind: "count" },
        { label: "Sales before GST", value: sum(lines, (l) => l.net), kind: "money" },
      ],
      ledger: null,
      trend: null,
      tables: [
        {
          title: "By artist",
          columns: cols(["Artist", "text"], ["Unsold now", "count"], ["Sold", "count"], ["Sold share", "percent"], ["Before GST", "money"], ...(asks ? [["Enquiries", "count"] as [string, Kind]] : [])),
          rows: [
            ...active.map((r) => ({
              href: `/app/artists/${r.id}`,
              cells: [r.name, r.here, r.copies, r.here + r.copies >= ENOUGH && r.copies >= 0 ? Math.round((100 * r.copies) / (r.here + r.copies)) : null, r.net, ...(asks ? [r.asked] : [])] as Cell[],
            })),
            ...(other.length ? [{ cells: [NO_ARTIST, null, sum(other, (l) => l.qty), null, sum(other, (l) => l.net), ...(asks ? [null] : [])] as Cell[] }] : []),
          ],
        },
      ],
      notes: [
        `The sold share is what was sold in the period, out of that and what is unsold today. It is left out below ${ENOUGH} works.`,
        "The sales add up to the Sales report for the same filter, which is compared with the ledger.",
        ...(s.location_id && asks ? ["Enquiries have no location, so all are counted."] : []),
      ],
    };
  }

  private async stock(tx: Tx, s: Scope): Promise<Body> {
    const works = await this.unsold(tx, s);
    const price = await hasPermission(tx, "inventory.price.read");
    const cost = await hasPermission(tx, "inventory.cost.read");
    const money = [...(price ? [["Price", "money"] as [string, Kind]] : []), ...(cost ? [["Cost", "money"] as [string, Kind]] : [])];
    const amounts = (of: typeof works): Cell[] => [...(price ? [sum(of, (w) => w.price)] : []), ...(cost ? [sum(of, (w) => w.cost)] : [])];
    const ages: [string, number, number][] = [["Up to 90 days", 0, 90], ["91 to 180 days", 91, 180], ["181 days to a year", 181, 365], ["Over a year", 366, Infinity]];
    const OWNERS = { owned: "Owned", consigned: "Consigned", loan_in: "On loan to us" };
    const foreign = works.filter((w) => w.foreign).length;
    return {
      figures: [
        { label: "Unsold works", value: works.length, kind: "count" },
        { label: "Copies", value: sum(works, (w) => w.copies), kind: "count" },
        ...(price ? [{ label: "At their price", value: sum(works, (w) => w.price), kind: "money" as const }] : []),
        { label: "Here over a year", value: works.filter((w) => w.days > 365).length, kind: "count" },
      ],
      ledger: null,
      trend: null,
      tables: [
        { title: "By age", columns: cols(["Age", "text"], ["Works", "count"], ["Copies", "count"], ...money), rows: ages.map(([label, min, max]) => { const of = works.filter((w) => w.days >= min && w.days <= max); return { cells: [label, of.length, sum(of, (w) => w.copies), ...amounts(of)] }; }) },
        { title: "By owner", columns: cols(["Owner", "text"], ["Works", "count"], ["Copies", "count"], ...money), rows: (["owned", "consigned", "loan_in"] as const).map((o) => { const of = works.filter((w) => w.ownership === o); return { cells: [OWNERS[o], of.length, sum(of, (w) => w.copies), ...amounts(of)] }; }) },
        {
          title: "Works, longest here first",
          columns: cols(["Number", "text"], ["Work", "text"], ["Artist", "text"], ["Added", "day"], ["Days", "count"], ["Copies", "count"], ...money),
          rows: works.map((w) => ({ href: `/app/inventory/${w.id}`, cells: [w.inventory_no, w.title, w.artist, w.added, w.days, w.copies, ...amounts([w])] })),
        },
      ],
      notes: [
        "Age counts from the day a work was added to Gallery OS. The price is for all unsold copies, artist's proofs left out. " + (cost ? "The cost is counted once for each work." : ""),
        ...(foreign ? [`Works priced in another currency, left out of the amounts: ${foreign}`] : []),
        ...(s.location_id ? ["Copies that were never given a location are left out."] : []),
      ],
    };
  }

  private async enquiries(tx: Tx, s: Scope): Promise<Body> {
    const { rows } = await tx.query<{ id: string; day: string; sender: string; work: string | null; stage: string; advisor: string | null; hours: number | null }>(
      `SELECT e.id, ${DAY("e.created_at")}::text AS day, coalesce(c.full_name, e.sender_name, e.sender_email, 'Unknown') AS sender, a.title AS work, e.stage, u.display_name AS advisor,
              (extract(epoch FROM e.first_reply_at - e.created_at) / 3600)::float8 AS hours
         FROM ${ENQUIRIES} LEFT JOIN artworks a ON a.id = e.artwork_id LEFT JOIN users u ON u.id = c.advisor_id
        WHERE ${VISIBLE("$1")} AND ${DAY("e.created_at")} BETWEEN $2 AND $3 ORDER BY e.created_at, e.id`,
      [await ownOnly(tx, "crm.contact.read"), s.from, s.to],
    );
    const stats = (of: typeof rows) => {
      const hours = of.flatMap((r) => r.hours ?? []).sort((a, b) => a - b);
      const middle = hours.length / 2;
      return {
        answered: hours.length,
        median: hours.length < ENOUGH ? null : Math.round(5 * (hours[Math.ceil(middle) - 1]! + hours[Math.floor(middle)]!)) / 10,
        day: of.length < ENOUGH ? null : Math.round((100 * hours.filter((h) => h <= 24).length) / of.length),
      };
    };
    const all = stats(rows);
    const waiting = rows.filter((r) => r.hours === null && !["won", "lost"].includes(r.stage));
    const by = (title: string, label: string, key: (r: (typeof rows)[number]) => string): Table => ({
      title,
      columns: cols([label, "text"], ["Enquiries", "count"], ["Answered", "count"], ["Median time to answer", "hours"], ["Within 24 hours", "percent"]),
      rows: [...group(rows, key)].map(([name, of]) => { const n = stats(of); return { cells: [name, of.length, n.answered, n.median, n.day] as Cell[] }; }).sort((a, b) => Number(b.cells[1]) - Number(a.cells[1])),
    });
    return {
      figures: [
        { label: "Enquiries", value: rows.length, kind: "count" },
        { label: "Answered", value: all.answered, kind: "count" },
        { label: "Median time to answer", value: all.median, kind: "hours" },
        { label: "Within 24 hours", value: all.day, kind: "percent" },
      ],
      ledger: null,
      trend: trend("Enquiries by month", "count", s.from, s.to, rows.map((r) => ({ day: r.day, value: 1 }))),
      tables: [
        { title: "Waiting for an answer", columns: cols(["From", "text"], ["Work", "text"], ["Received", "day"], ["Advisor", "text"]), rows: waiting.map((r) => ({ href: `/app/inbox/${r.id}`, cells: [r.sender, r.work, r.day, r.advisor] })) },
        by("By advisor", "Advisor", (r) => r.advisor ?? "Nobody"),
        by("By stage", "Stage", (r) => capital(r.stage.replace("_", " "))),
      ],
      notes: [`An enquiry is answered when someone marks it so in the inbox. Medians and shares are left out below ${ENOUGH}.`],
    };
  }

  /** ANL-001, §16.11 listing performance. */
  private async views(tx: Tx, s: Scope): Promise<Body> {
    const contacts = await hasPermission(tx, "crm.contact.read");
    const { rows } = await tx.query<{ day: string; id: string; title: string; artist: string; views: number }>(
      `SELECT v.day::text AS day, a.id, a.title, r.name AS artist, v.views FROM artwork_views v JOIN artworks a ON a.id = v.artwork_id JOIN artists r ON r.id = a.artist_id WHERE v.day BETWEEN $1 AND $2`,
      [s.from, s.to],
    );
    const asked = new Map(
      contacts
        ? (await tx.query<{ id: string; n: number }>(`SELECT artwork_id AS id, count(*)::int AS n FROM enquiries WHERE artwork_id IS NOT NULL AND ${DAY("created_at")} BETWEEN $1 AND $2 GROUP BY 1`, [s.from, s.to])).rows.map((r) => [r.id, r.n])
        : [],
    );
    const works = [...group(rows, (r) => r.id)].map(([id, of]) => ({ id, title: of[0]!.title, artist: of[0]!.artist, views: sum(of, (r) => r.views), asked: asked.get(id) ?? 0 })).sort((a, b) => b.views - a.views || a.title.localeCompare(b.title));
    const total = sum(works, (w) => w.views);
    return {
      figures: [
        { label: "Views", value: total, kind: "count" },
        { label: "Works viewed", value: works.length, kind: "count" },
        ...(contacts ? [{ label: "Enquiries about them", value: sum(works, (w) => w.asked), kind: "count" as const }] : []),
      ],
      ledger: null,
      trend: trend("Views by month", "count", s.from, s.to, rows.map((r) => ({ day: r.day, value: r.views }))),
      tables: [
        {
          title: "By work",
          columns: cols(["Work", "text"], ["Artist", "text"], ["Views", "count"], ...(contacts ? [["Enquiries", "count"] as [string, Kind]] : [])),
          rows: works.map((w) => ({ href: `/app/inventory/${w.id}`, cells: [w.title, w.artist, w.views, ...(contacts ? [w.asked] : [])] })),
        },
      ],
      notes: ["A page opened again in the same browser tab on the same day counts once. Your own staff, when signed in, and search engines are not counted. Nobody is identified."],
    };
  }

  // --- shared rows -----------------------------------------------------------------------------------------------

  /** Lines of invoices issued in the period; those of credit notes take off. */
  private async soldLines(tx: Tx, s: Scope) {
    const { rows } = await tx.query<{ artist_id: string | null; artist: string | null; category: string | null; qty: number; net: number }>(
      `SELECT a.artist_id, r.name AS artist, a.category, CASE i.kind WHEN 'credit_note' THEN -l.qty ELSE l.qty END AS qty, CASE i.kind WHEN 'credit_note' THEN -l.taxable_minor ELSE l.taxable_minor END AS net
         FROM ${DOCUMENTS} JOIN invoice_lines l ON l.invoice_id = i.id LEFT JOIN artworks a ON a.id = l.artwork_id LEFT JOIN artists r ON r.id = a.artist_id
        WHERE i.kind IN ('tax_invoice','credit_note') AND i.status <> 'draft' AND ${DAY("i.issued_at")} BETWEEN $3 AND $4`,
      [s.own, s.location_id, s.from, s.to],
    );
    return rows;
  }

  /** Works with their numbered copies that are neither sold nor retired. shortcut: the first 500 copies of a work, as on the editions screen. */
  private async unsold(tx: Tx, s: Scope) {
    const { rows } = await tx.query<{ id: string; inventory_no: string; title: string; artist_id: string; artist: string; ownership: "owned" | "consigned" | "loan_in"; added: string; days: number; copies: number; foreign: boolean; price: number; cost: number }>(
      `SELECT a.id, a.inventory_no, a.title, a.artist_id, r.name AS artist, a.ownership, ${DAY("a.created_at")}::text AS added, $2::date - ${DAY("a.created_at")} AS days, count(*)::int AS copies, a.currency <> 'INR' AS foreign,
              CASE WHEN a.currency = 'INR' THEN coalesce(sum(coalesce(e.price_minor, a.retail_price_minor)), 0) ELSE 0 END::bigint AS price,
              CASE WHEN a.currency = 'INR' THEN coalesce(a.cost_price_minor, 0) ELSE 0 END::bigint AS cost
         FROM artworks a JOIN artists r ON r.id = a.artist_id CROSS JOIN LATERAL generate_series(1, least(a.edition_size, 500)) n
         LEFT JOIN editions e ON e.artwork_id = a.id AND e.kind = 'numbered' AND e.copy_no = n
        WHERE a.status NOT IN ('sold','returned','archived') AND (e.id IS NULL OR (e.retired_at IS NULL AND NOT ${SOLD}))
          AND ($1::uuid IS NULL OR EXISTS (SELECT 1 FROM current_locations p WHERE p.edition_id = e.id AND p.location_id = $1))
        GROUP BY a.id, r.name ORDER BY a.created_at, a.id`,
      [s.location_id, today()],
    );
    return rows;
  }
}
