import { toCsv } from "../common/csv.js";
import { FOREIGN, STATES } from "./tax.js";

/** Pure functions that turn a month's issued documents and journals into files for the accountant. Amounts come in paise. */

export interface DocLine {
  description: string;
  hsn: string | null;
  qty: number;
  unit_minor: number;
  discount_minor: number;
  tax_rate_bps: number | null;
  /** The price after any discount. */
  taxable_minor: number;
  /** What GST is charged on: less than that under the margin scheme. */
  gst_value_minor: number;
  /** Margin scheme only: what the gallery paid. */
  purchase_minor: number | null;
  cgst_minor: number;
  sgst_minor: number;
  igst_minor: number;
}
export interface Doc {
  id: string;
  kind: "tax_invoice" | "credit_note";
  number: string;
  day: string;
  supply_type: "domestic" | "export";
  gstin: string | null;
  buyer_name: string;
  buyer_gstin: string | null;
  place_of_supply: string | null;
  lut_number: string | null;
  total_minor: number;
  due_on: string | null;
  /** The invoice a credit note is for: it decides where the note is reported. */
  reference: { number: string; day: string; total_minor: number } | null;
  lines: DocLine[];
}
export interface Entry {
  journal_id: string;
  source: "invoice" | "payment" | "refund" | "payout" | "settlement";
  account: string;
  /** Debits are positive, credits negative. */
  amount_minor: number;
  day: string;
  number: string;
  party: string;
  credit_note: boolean;
}

export const rupees = (minor: number) => minor / 100;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 07-Jan-2027, as the return's templates want it. */
const dated = (day: string) => `${day.slice(8)}-${MONTHS[Number(day.slice(5, 7)) - 1]}-${day.slice(0, 4)}`;
const place = (code: string | null) => (code ? `${code}-${code === FOREIGN ? "Foreign Country" : STATES[code]}` : "");
const taxOf = (l: DocLine) => l.cgst_minor + l.sgst_minor + l.igst_minor;
const between = (d: Doc) => d.place_of_supply !== d.gstin?.slice(0, 2);

/** The part of GSTR-1 that a document is reported in. */
export function section(d: Doc, b2clAbove: number): "b2b" | "b2cl" | "b2cs" | "exp" {
  if (d.supply_type === "export") return "exp";
  if (d.buyer_gstin) return "b2b";
  return between(d) && (d.reference?.total_minor ?? d.total_minor) > b2clAbove ? "b2cl" : "b2cs";
}

function group<T, R>(items: T[], key: (t: T) => string, start: (t: T) => R, add: (r: R, t: T) => void): R[] {
  const found = new Map<string, R>();
  for (const item of items) {
    const k = key(item);
    if (!found.has(k)) found.set(k, start(item));
    add(found.get(k)!, item);
  }
  return [...found.values()];
}

/** A document's taxable value by rate, in percent. An export under a letter of undertaking has none. */
const byRate = (d: Doc) =>
  group(d.lines, (l) => String(l.tax_rate_bps), (l) => ({ rate: d.lut_number && d.supply_type === "export" ? 0 : (l.tax_rate_bps ?? 0) / 100, taxable: 0 }), (r, l) => (r.taxable += l.gst_value_minor));

export interface HsnRow {
  hsn: string;
  rate: number;
  qty: number;
  total_minor: number;
  taxable_minor: number;
  cgst_minor: number;
  sgst_minor: number;
  igst_minor: number;
}
/** Net of credit notes. */
export function hsnSummary(docs: Doc[]): HsnRow[] {
  const lines = docs.flatMap((d) => d.lines.map((l) => ({ l, sign: d.kind === "credit_note" ? -1 : 1, rate: d.lut_number && d.supply_type === "export" ? 0 : (l.tax_rate_bps ?? 0) / 100 })));
  return group(
    lines,
    ({ l, rate }) => `${l.hsn} ${rate}`,
    ({ l, rate }): HsnRow => ({ hsn: l.hsn ?? "", rate, qty: 0, total_minor: 0, taxable_minor: 0, cgst_minor: 0, sgst_minor: 0, igst_minor: 0 }),
    (r, { l, sign }) => {
      r.qty += sign * l.qty;
      r.total_minor += sign * (l.taxable_minor + taxOf(l));
      r.taxable_minor += sign * l.gst_value_minor;
      for (const key of ["cgst_minor", "sgst_minor", "igst_minor"] as const) r[key] += sign * l[key];
    },
  ).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate);
}

/** The month's first and last number of each kind, for the list of documents issued. */
export function series(docs: Doc[]): { kind: Doc["kind"]; from: string; to: string; count: number; gap: boolean }[] {
  const serial = (n: string) => Number(n.split("/").pop());
  return (["tax_invoice", "credit_note"] as const).flatMap((kind) => {
    // By year too: a new financial year starts again at 1.
    return group(
      docs.filter((d) => d.kind === kind).sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true })),
      (d) => d.number.split("/").slice(0, -1).join("/"),
      (d) => ({ kind, from: d.number, to: d.number, count: 0, gap: false as boolean }),
      (s, d) => {
        s.gap ||= s.count > 0 && serial(d.number) !== serial(s.to) + 1;
        s.to = d.number;
        s.count++;
      },
    );
  });
}

/**
 * GSTR-1 as the return's own CSV sheets, one file each.
 * shortcut: no amendments, advances, SEZ or e-commerce supplies; the gallery does not make them here.
 */
export function gstr1(docs: Doc[], b2clAbove: number): Record<string, string> {
  const files: Record<string, unknown[][]> = {
    b2b: [["GSTIN/UIN of Recipient", "Receiver Name", "Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Reverse Charge", "Applicable % of Tax Rate", "Invoice Type", "E-Commerce GSTIN", "Rate", "Taxable Value", "Cess Amount"]],
    b2cl: [["Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"]],
    b2cs: [["Type", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"]],
    cdnr: [["GSTIN/UIN of Recipient", "Receiver Name", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Reverse Charge", "Note Supply Type", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"]],
    cdnur: [["UR Type", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"]],
    exp: [["Export Type", "Invoice Number", "Invoice date", "Invoice Value", "Port Code", "Shipping Bill Number", "Shipping Bill Date", "Rate", "Taxable Value", "Cess Amount"]],
    exemp: [["Description", "Nil Rated Supplies", "Exempted(other than nil rated/non GST supply)", "Non-GST Supplies"]],
  };
  const small: { pos: string; rate: number; taxable: number }[] = [];
  const nil: { what: string; taxable: number }[] = [];
  for (const d of docs) {
    const where = section(d, b2clAbove);
    const note = d.kind === "credit_note";
    for (const { rate, taxable } of byRate(d)) {
      const total = rupees(d.total_minor);
      const value = rupees(taxable);
      if (where === "exp") {
        const pays = d.lut_number ? "WOPAY" : "WPAY";
        if (note) files.cdnur!.push([d.lut_number ? "EXPWOP" : "EXPWP", d.number, dated(d.day), "C", "", total, "", rate, value, 0]);
        else files.exp!.push([pays, d.number, dated(d.day), total, "", "", "", rate, value, 0]);
      } else if (rate === 0) {
        nil.push({ what: `${between(d) ? "Inter-State" : "Intra-State"} supplies to ${d.buyer_gstin ? "registered" : "unregistered"} persons`, taxable: note ? -taxable : taxable });
      } else if (where === "b2b") {
        if (note) files.cdnr!.push([d.buyer_gstin, d.buyer_name, d.number, dated(d.day), "C", place(d.place_of_supply), "N", "Regular B2B", total, "", rate, value, 0]);
        else files.b2b!.push([d.buyer_gstin, d.buyer_name, d.number, dated(d.day), total, place(d.place_of_supply), "N", "", "Regular B2B", "", rate, value, 0]);
      } else if (where === "b2cl") {
        if (note) files.cdnur!.push(["B2CL", d.number, dated(d.day), "C", place(d.place_of_supply), total, "", rate, value, 0]);
        else files.b2cl!.push([d.number, dated(d.day), total, place(d.place_of_supply), "", rate, value, 0, ""]);
      } else small.push({ pos: place(d.place_of_supply), rate, taxable: note ? -taxable : taxable });
    }
  }
  for (const s of group(small, (x) => `${x.pos} ${x.rate}`, (x) => ({ ...x, taxable: 0 }), (r, x) => (r.taxable += x.taxable))) files.b2cs!.push(["OE", s.pos, "", s.rate, rupees(s.taxable), 0, ""]);
  for (const s of group(nil, (x) => x.what, (x) => ({ ...x, taxable: 0 }), (r, x) => (r.taxable += x.taxable))) files.exemp!.push([s.what, rupees(s.taxable), 0, 0]);
  // Since May 2025 the HSN table has one part for registered buyers and one for the others, exports included.
  for (const [name, some] of [["hsn(b2b)", docs.filter((d) => section(d, b2clAbove) === "b2b")], ["hsn(b2c)", docs.filter((d) => section(d, b2clAbove) !== "b2b")]] as const) {
    files[name] = [["HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate", "Taxable Value", "Integrated Tax Amount", "Central Tax Amount", "State/UT Tax Amount", "Cess Amount"],
      ...hsnSummary(some).map((h) => [h.hsn, "", "NOS-NUMBERS", h.qty, rupees(h.total_minor), h.rate, rupees(h.taxable_minor), rupees(h.igst_minor), rupees(h.cgst_minor), rupees(h.sgst_minor), 0])];
  }
  files.docs = [["Nature of Document", "Sr. No. From", "Sr. No. To", "Total Number", "Cancelled"],
    ...series(docs).map((s) => [s.kind === "tax_invoice" ? "Invoices for outward supply" : "Credit Note", s.from, s.to, s.count, 0])];
  const margin = docs.flatMap((d) => d.lines.filter((l) => l.purchase_minor !== null).map((l) => ({ d, l, sign: d.kind === "credit_note" ? -1 : 1 })));
  // Not a sheet of the return: the record of what was paid that the margin scheme asks for.
  if (margin.length) files["margin-scheme-record"] = [["Document", "Date", "Work", "Selling price", "Purchase price", "Value for GST", "Rate", "GST"],
    ...margin.map(({ d, l, sign }) => [d.number, dated(d.day), l.description, rupees(sign * l.taxable_minor), rupees(sign * l.purchase_minor!), rupees(sign * l.gst_value_minor), (l.tax_rate_bps ?? 0) / 100, rupees(sign * taxOf(l))])];
  return Object.fromEntries(Object.entries(files).map(([name, rows]) => [`${name}.csv`, toCsv(rows)]));
}

// --- Tally -------------------------------------------------------------------------------------------------------

const LEDGERS: Record<string, [name: string, group: string]> = {
  sales: ["Art Sales", "Sales Accounts"], cgst: ["Output CGST", "Duties & Taxes"], sgst: ["Output SGST", "Duties & Taxes"], igst: ["Output IGST", "Duties & Taxes"],
  cash: ["Cash", "Cash-in-Hand"], bank: ["Gallery Bank Account", "Bank Accounts"], artist_share: ["Artists' Share of Sales", "Direct Expenses"], tds_payable: ["TDS Payable", "Duties & Taxes"],
  gateway: ["Razorpay Balance", "Current Assets"], gateway_fees: ["Payment Gateway Fees", "Indirect Expenses"], gateway_gst: ["GST on Payment Gateway Fees", "Duties & Taxes"],
};
const xml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
/** A buyer's own ledger, never one of ours that happens to have the same name. */
const buyer = (name: string) => (Object.values(LEDGERS).some(([own]) => own.toLowerCase() === name.toLowerCase()) ? `${name} (buyer)` : name);
const envelope = (report: string, messages: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>${report}</REPORTNAME></REQUESTDESC><REQUESTDATA>\n${messages
    .map((m) => `<TALLYMESSAGE xmlns:UDF="TallyUDF">${m}</TALLYMESSAGE>`)
    .join("\n")}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;

/** The month's journals as Tally vouchers, and the ledgers they use. Tally writes a debit as a negative amount. */
export function tally(entries: Entry[]): Record<string, string> {
  const used = new Map<string, string>();
  const name = (e: Entry) => {
    const [ledger, parent] = LEDGERS[e.account] ?? [buyer(e.party), "Sundry Debtors"];
    used.set(ledger, parent);
    return ledger;
  };
  const vouchers = group(entries, (e) => e.journal_id, (): Entry[] => [], (r, e) => void r.push(e)).map((journal) => {
    const first = journal[0]!;
    const type = { invoice: first.credit_note ? "Credit Note" : "Sales", payment: "Receipt", refund: "Payment", payout: "Payment", settlement: "Journal" }[first.source];
    const rows = journal.map(
      (e) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(name(e))}</LEDGERNAME><ISDEEMEDPOSITIVE>${e.amount_minor > 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${(-e.amount_minor / 100).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`,
    );
    return `<VOUCHER REMOTEID="${first.journal_id}" VCHTYPE="${type}" ACTION="Create"><DATE>${first.day.replaceAll("-", "")}</DATE><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(first.number)}</VOUCHERNUMBER><REFERENCE>${xml(first.number)}</REFERENCE><NARRATION>${xml(first.party)}</NARRATION>${rows.join("")}</VOUCHER>`;
  });
  const masters = [...used].map(([ledger, parent]) => `<LEDGER NAME="${xml(ledger)}" ACTION="Create"><NAME.LIST><NAME>${xml(ledger)}</NAME></NAME.LIST><PARENT>${xml(parent)}</PARENT></LEDGER>`);
  return { "1-ledgers.xml": envelope("All Masters", masters), "2-vouchers.xml": envelope("Vouchers", vouchers) };
}

// --- Zoho Books ----------------------------------------------------------------------------------------------------

/** Invoices and credit notes, one row for each line; Zoho asks which column is which when they are imported. */
export function zoho(docs: Doc[]): Record<string, string> {
  const rows = (kind: Doc["kind"]) =>
    docs.filter((d) => d.kind === kind).flatMap((d) =>
      d.lines.map((l) => [
        d.day, d.number, ...(kind === "credit_note" ? [d.reference?.number] : [d.due_on]), d.buyer_name,
        d.supply_type === "export" ? "overseas" : d.buyer_gstin ? "business_gst" : "consumer", d.buyer_gstin, d.place_of_supply && d.place_of_supply !== FOREIGN ? STATES[d.place_of_supply] : "",
        l.description, l.hsn, l.qty, rupees(l.unit_minor), rupees(l.discount_minor), rupees(l.gst_value_minor), taxOf(l) ? (l.tax_rate_bps ?? 0) / 100 : 0, rupees(l.cgst_minor), rupees(l.sgst_minor), rupees(l.igst_minor), rupees(l.taxable_minor + taxOf(l)),
      ]),
    );
  const head = (what: string, second: string) => [`${what} Date`, `${what} Number`, second, "Customer Name", "GST Treatment", "GST Identification Number (GSTIN)", "Place of Supply", "Item Desc", "HSN/SAC", "Quantity", "Item Price", "Discount Amount", "Taxable Amount", "Item Tax %", "CGST", "SGST", "IGST", "Item Total"];
  return { "invoices.csv": toCsv([head("Invoice", "Due Date"), ...rows("tax_invoice")]), "credit-notes.csv": toCsv([head("Credit Note", "Associated Invoice Number"), ...rows("credit_note")]) };
}
