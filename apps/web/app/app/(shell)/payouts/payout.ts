export interface Account {
  holder_name: string;
  number: string;
  ifsc: string;
  pan: string | null;
  approved_at: string | null;
}

export interface PayoutRow {
  id: string;
  number: string;
  net_minor: number;
  status: keyof typeof STATUS;
  prepared_at: string;
  paid_on: string | null;
}

/** A sale of a consigned work, with how the owner's share comes about. */
export interface Sale {
  line_id: string;
  invoice_id: string;
  invoice: string;
  sold_on: string;
  description: string;
  consignment_id: string;
  agreement: string;
  price_minor: number;
  discount_minor: number;
  base_minor: number;
  share_bps: number;
  share_minor: number;
  /** What it adds to a statement now: the share, or what was paid too much. */
  amount_minor: number;
  gallery_minor: number;
  due_on: string | null;
  pay_by: string | null;
  held_reason: string | null;
  state: "due" | "reversal" | "unpaid" | "window" | "held" | "stated";
}

export interface Payee {
  id: string;
  name: string;
  kind: "artist" | "contact";
  sales: Sale[];
  payouts: PayoutRow[];
  prepares: boolean;
  due_minor: number;
  account: Account | null;
  proposed: (Account & { by: string }) | null;
}

export interface PayoutItem {
  position: number;
  kind: "sale" | "reversal" | "adjustment";
  description: string;
  invoice: string | null;
  sold_on: string | null;
  agreement: string | null;
  price_minor: number | null;
  discount_minor: number | null;
  base_minor: number | null;
  share_bps: number | null;
  amount_minor: number;
}

export interface Payout extends PayoutRow {
  payee_id: string;
  payee_name: string;
  payee_address: string | null;
  payee_email: string | null;
  gallery_name: string;
  gallery_address: string | null;
  gstin: string | null;
  share_minor: number;
  adjust_minor: number;
  tds_bps: number;
  tds_section: string | null;
  tds_minor: number;
  prepared_by: string;
  released_by: string | null;
  released_at: string | null;
  method: string | null;
  reference: string | null;
  cancelled_reason: string | null;
  account: Account | null;
  items: PayoutItem[];
  approval: { waiting: boolean; status: string; note: string | null; by: string | null };
  prepares: boolean;
  /** Prepared by the person looking at it. */
  mine: boolean;
}

export const STATUS = { prepared: "Waiting for approval", released: "Approved, to be paid", paid: "Paid", cancelled: "Cancelled" } as const;
export const percent = (bps: number) => `${bps / 100}%`;
