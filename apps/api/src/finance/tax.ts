/**
 * The GST engine (bible §29.3): pure functions, amounts in paise. Rates come from the gallery's confirmed,
 * effective-dated table and never live here.
 * shortcut: no reverse charge, composition, SEZ supplies, cess or rounding to the rupee; each needs
 * an accountant's review first (§29.3).
 */
export type TaxMode = "intra" | "inter" | "none";

export interface Tax {
  cgst: number;
  sgst: number;
  igst: number;
}

/** Outside India, as GST returns code it. */
export const FOREIGN = "96";

export const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana",
  "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland",
  "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand",
  "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
};

/** Same state: CGST and SGST. Another state, or an export with tax paid: IGST. No GSTIN, or an export under LUT: none. */
export function taxMode(sale: { gstin: string | null; placeOfSupply: string | null; export: boolean; lut: boolean }): TaxMode {
  if (!sale.gstin) return "none";
  if (sale.export) return sale.lut ? "none" : "inter";
  return sale.placeOfSupply === sale.gstin.slice(0, 2) ? "intra" : "inter";
}

/** amount × rate, to the nearest paisa with halves up. BigInt, because crores in paise times basis points pass 2^53. */
function share(amount: number, rateBps: number, parts: number): number {
  const divisor = 10_000n * BigInt(parts);
  return Number((2n * BigInt(amount) * BigInt(rateBps) + divisor) / (2n * divisor));
}

export function lineTax(taxable: number, rateBps: number, mode: TaxMode): Tax {
  if (mode === "none") return { cgst: 0, sgst: 0, igst: 0 };
  if (mode === "inter") return { cgst: 0, sgst: 0, igst: share(taxable, rateBps, 1) };
  const half = share(taxable, rateBps, 2);
  return { cgst: half, sgst: half, igst: 0 };
}

/** What GST is charged on: the price, or under the margin scheme (rule 32(5)) what is left of it after what the gallery paid. The database has the same rule (gst_value). */
export const gstValue = (taxable: number, purchase: number | null) => (purchase === null ? taxable : Math.max(taxable - purchase, 0));

const PREFIX: Record<string, string> = { quote: "QT", proforma: "PI", tax_invoice: "INV", credit_note: "CN", receipt: "RCT", challan: "DC", intake: "IN", payout: "AS" };

/** The Indian financial year (April to March) of a day given as YYYY-MM-DD: '2026-27'. */
export function financialYear(day: string): string {
  const [year, month] = day.split("-").map(Number) as [number, number];
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** INV/26-27/0001. GST rule 46 allows 16 characters, which this keeps up to number 999999. */
export function documentNumber(kind: string, fy: string, n: number): string {
  return `${PREFIX[kind]}/${fy.slice(2)}/${String(n).padStart(4, "0")}`;
}

/** Today in India, YYYY-MM-DD: the day a document gets its date, rate and financial year from. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();
