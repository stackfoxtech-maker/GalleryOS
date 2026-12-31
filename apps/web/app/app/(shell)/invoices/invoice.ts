export interface InvoiceLine {
  id: string;
  artwork_id: string | null;
  description: string;
  hsn: string | null;
  qty: number;
  unit_minor: number;
  discount_minor: number;
  tax_rate_bps: number | null;
  taxable_minor: number;
  /** What GST is charged on: less than the price under the margin scheme. */
  gst_value_minor: number;
  cgst_minor: number;
  sgst_minor: number;
  igst_minor: number;
  /** Drafts, for whoever may see what works cost: whether the line can use the margin scheme, what was paid, and what the inventory says. */
  margin?: boolean;
  purchase_minor?: number | null;
  cost_minor?: number | null;
}

export interface Invoice {
  id: string;
  kind: "quote" | "proforma" | "tax_invoice" | "credit_note";
  status: keyof typeof STATUS_LABELS;
  supply_type: "domestic" | "export";
  location_id: string;
  gstin: string | null;
  number: string | null;
  supplier_name: string | null;
  supplier_address: string | null;
  buyer_name: string;
  buyer_address: string | null;
  buyer_gstin: string | null;
  place_of_supply: string | null;
  /** The place of supply by name. */
  place: string | null;
  lut_number: string | null;
  taxable_minor: number;
  cgst_minor: number;
  sgst_minor: number;
  igst_minor: number;
  total_minor: number;
  due_on: string | null;
  terms: string | null;
  schedule: { label: string; due_on: string; amount_minor: number }[];
  payment_details: string | null;
  issued_at: string | null;
  version: number;
  contact_id: string;
  contact: string;
  reference_id: string | null;
  reference_number: string | null;
  credit_note_id: string | null;
  credit_note_number: string | null;
  lines: InvoiceLine[];
  flags: { code: string; status: string }[];
  /** Issued documents only. */
  mail?: { can_email: boolean; reminds: boolean; quiet: boolean; overdue_since: string | null };
  notices?: { id: string; kind: "copy" | "reminder"; created_at: string; by: string | null }[];
  payments?: { id: string; receipt_number: string; method: string; amount_minor: number; refunded_minor: number; received_on: string }[];
}

/** What a draft also comes with: everything its editor needs, and what still stops it from being issued. */
export interface Draft extends Invoice {
  states: Record<string, string>;
  locations: { id: string; name: string; gstin: string | null; address: string | null }[];
  rates: { hsn: string; description: string; rate_bps: number }[];
  buyer_pan: { needed: boolean; kind: "pan" | "declaration" | null };
  problems: string[];
  /** Only the size of a discount is in the way, which someone else can approve. */
  discount_only: boolean;
}

export const KIND_LABELS = { quote: "Quote", proforma: "Proforma invoice", tax_invoice: "Invoice", credit_note: "Credit note" } as const;
export const STATUS_LABELS = { draft: "Draft", issued: "Issued", part_paid: "Part paid", paid: "Paid", cancelled: "Cancelled by credit note" } as const;

/** Rupees with paise: "₹2,62,500.00". */
export const money = (minor: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(minor / 100);

/** A calendar day ("2027-01-07") or a moment, as a day in India. */
export const day = (value: string) =>
  new Date(value.length === 10 ? `${value}T00:00:00+05:30` : value).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
