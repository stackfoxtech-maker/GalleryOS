import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "../common/csv.js";
import { gstr1, hsnSummary, section, series, tally, zoho, type Doc, type Entry } from "./returns.js";

const LIMIT = 1_00_000_00;
const doc = (number: string, taxable: number, more: Partial<Doc> = {}, rate = 500): Doc => {
  const d = { id: number, kind: "tax_invoice", number, day: "2027-01-07", supply_type: "domestic", gstin: "27AAPFU0939F1ZV", buyer_name: "Meera", buyer_gstin: null, place_of_supply: "27", lut_number: null, due_on: null, reference: null, ...more } as Doc;
  const tax = d.lut_number ? 0 : (taxable * rate) / 10_000;
  const intra = d.place_of_supply === "27";
  const line = { description: "Monsoon", hsn: "9701", qty: 1, unit_minor: taxable, discount_minor: 0, tax_rate_bps: rate, taxable_minor: taxable, gst_value_minor: taxable, purchase_minor: null, cgst_minor: intra ? tax / 2 : 0, sgst_minor: intra ? tax / 2 : 0, igst_minor: intra ? 0 : tax };
  return { ...d, lines: [line], total_minor: taxable + tax };
};
const note = (number: string, of: Doc) => ({ ...of, number, kind: "credit_note" as const, reference: { number: of.number, day: of.day, total_minor: of.total_minor } });
const rows = (csv: string | undefined) => parseCsv(csv!).slice(1);

const home = doc("INV/26-27/0001", 1_000_00);
const firm = doc("INV/26-27/0002", 2_000_00, { buyer_name: "Tate, India", buyer_gstin: "29AAGCB7383J1Z4", place_of_supply: "29" });
const far = doc("INV/26-27/0003", 1_00_000_00, { place_of_supply: "07" });
const near = doc("INV/26-27/0004", 95_000_00, { place_of_supply: "07" }); // ₹99,750 with tax
const abroad = doc("INV/26-27/0005", 5_000_00, { supply_type: "export", place_of_supply: "96", lut_number: "LUT1" });
const free = doc("INV/26-27/0006", 700_00, {}, 0);
const all = [home, firm, far, near, abroad, free, note("CN/26-27/0001", home), note("CN/26-27/0002", firm), note("CN/26-27/0003", far)];

test("each document is reported in its own part of GSTR-1", () => {
  assert.deepEqual([home, firm, far, near, abroad].map((d) => section(d, LIMIT)), ["b2cs", "b2b", "b2cl", "b2cs", "exp"]);
  const files = gstr1(all, LIMIT);
  assert.deepEqual(rows(files["b2b.csv"]), [["29AAGCB7383J1Z4", "Tate, India", "INV/26-27/0002", "07-Jan-2027", "2100", "29-Karnataka", "N", "", "Regular B2B", "", "5", "2000", "0"]]);
  assert.deepEqual(rows(files["b2cl.csv"])[0]!.slice(0, 4), ["INV/26-27/0003", "07-Jan-2027", "105000", "07-Delhi"]);
  assert.deepEqual(rows(files["b2cs.csv"]), [["OE", "27-Maharashtra", "", "5", "0", "0", ""], ["OE", "07-Delhi", "", "5", "95000", "0", ""]], "net of a small buyer's credit note");
  assert.equal(rows(files["cdnr.csv"]).length, 1);
  assert.deepEqual(rows(files["cdnur.csv"])[0]!.slice(0, 2), ["B2CL", "CN/26-27/0003"]);
  assert.deepEqual(rows(files["exp.csv"])[0]!.slice(0, 2), ["WOPAY", "INV/26-27/0005"]);
  assert.deepEqual(rows(files["exemp.csv"]), [["Intra-State supplies to unregistered persons", "700", "0", "0"]]);
  assert.deepEqual(rows(files["docs.csv"])[0], ["Invoices for outward supply", "INV/26-27/0001", "INV/26-27/0006", "6", "0"]);
});

test("the HSN summary adds up to the documents, credit notes taken off", () => {
  const net = (key: "taxable_minor" | "igst_minor") => all.reduce((n, d) => n + (d.kind === "credit_note" ? -1 : 1) * d.lines[0]![key], 0);
  const sum = (key: "taxable_minor" | "igst_minor") => hsnSummary(all).reduce((n, h) => n + h[key], 0);
  assert.equal(sum("taxable_minor"), net("taxable_minor"));
  assert.equal(sum("igst_minor"), net("igst_minor"));
});

test("a hole in the numbers is found, a new financial year is not one", () => {
  assert.deepEqual(series([home, far]).map((s) => s.gap), [true]);
  assert.deepEqual(series([doc("INV/26-27/0009", 1), doc("INV/26-27/0010", 1), doc("INV/27-28/0001", 1)]).map((s) => [s.count, s.gap]), [[2, false], [1, false]]);
});

test("Tally gets balanced vouchers, escaped names and a ledger for every name used", () => {
  const e = (journal_id: string, source: Entry["source"], account: string, amount_minor: number, party = "Rao & <Sons>"): Entry => ({ journal_id, source, account, amount_minor, party, day: "2027-01-07", number: "INV/26-27/0001", credit_note: false });
  const { "1-ledgers.xml": ledgers, "2-vouchers.xml": vouchers } = tally([
    e("a", "invoice", "receivable", 105_00), e("a", "invoice", "sales", -100_00), e("a", "invoice", "igst", -5_00),
    e("b", "payment", "cash", 105_00, "Cash"), e("b", "payment", "receivable", -105_00, "Cash"),
  ]);
  assert.match(vouchers!, /<DATE>20270107<\/DATE><VOUCHERTYPENAME>Sales</);
  assert.match(vouchers!, /<LEDGERNAME>Rao &#38; &#60;Sons&#62;<\/LEDGERNAME><ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE><AMOUNT>-105\.00</);
  for (const v of vouchers!.split("</VOUCHER>").slice(0, -1)) assert.equal([...v.matchAll(/<AMOUNT>(-?[\d.]+)</g)].reduce((n, m) => n + Number(m[1]), 0), 0);
  for (const m of vouchers!.matchAll(/<LEDGERNAME>(.*?)</g)) assert.ok(ledgers!.includes(`<LEDGER NAME="${m[1]}"`), m[1]);
  assert.ok(ledgers!.includes("Cash (buyer)"), "a buyer called Cash is not the cash account");
});

test("Zoho gets a row for each line", () => {
  assert.equal(rows(zoho(all)["invoices.csv"]).length, 6);
  assert.equal(rows(zoho(all)["credit-notes.csv"])[0]![2], "INV/26-27/0001");
});

test("under the margin scheme the return has the margin, and the purchase price is on record", () => {
  const d = doc("INV/26-27/0009", 1_000_00);
  const l = { ...d.lines[0]!, gst_value_minor: 400_00, purchase_minor: 600_00, cgst_minor: 10_00, sgst_minor: 10_00 };
  const resale = { ...d, lines: [l], total_minor: 1_020_00 };
  const files = gstr1([resale, note("CN/26-27/0009", resale), resale], LIMIT);
  assert.deepEqual(rows(files["b2cs.csv"]), [["OE", "27-Maharashtra", "", "5", "400", "0", ""]]);
  assert.deepEqual(rows(files["hsn(b2c).csv"])[0]!.slice(3, 7), ["1", "1020", "5", "400"]);
  assert.deepEqual(rows(files["margin-scheme-record.csv"])[0], ["INV/26-27/0009", "07-Jan-2027", "Monsoon", "1000", "600", "400", "5", "20"]);
  assert.equal(gstr1(all, LIMIT)["margin-scheme-record.csv"], undefined);
});
