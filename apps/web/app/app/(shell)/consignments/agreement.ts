import { day } from "../invoices/invoice";

export interface Clause {
  title: string;
  text: string;
}

/** The wording that was sent, exactly: what the hash is of. */
export interface AgreementText {
  title: string;
  reference: string;
  gallery: { name: string; address: string | null; gstin: string | null; signatory: string };
  party: { name: string; address: string | null };
  works: { inventory_no: string; description: string; agreed_price_minor: number | null; share_bps: number }[];
  clauses: Clause[];
}

export interface AgreementWork {
  artwork_id: string;
  inventory_no: string;
  title: string;
  status: string;
  retail_price_minor: number | null;
  artist: string;
  agreed_price_minor: number | null;
  artist_share_bps: number | null;
  returned_on: string | null;
}

export interface Agreement {
  id: string;
  reference: string;
  artist_id: string | null;
  contact_id: string | null;
  party_name: string;
  party_email: string | null;
  party_address: string | null;
  starts_on: string;
  ends_on: string | null;
  artist_share_bps: number;
  terms: { discount: "shared" | "gallery"; return_days: number; pay_days: number; clauses: Clause[] };
  status: "draft" | "sent" | "declined" | "signed" | "replaced" | "ended";
  state: keyof typeof STATE_LABELS;
  document_sha256: string | null;
  sent_by: string | null;
  sent_at: string | null;
  signed_at: string | null;
  signed_name: string | null;
  signed_method: "link" | "paper" | null;
  decline_reason: string | null;
  ended_at: string | null;
  ended_reason: string | null;
  amends_id: string | null;
  amends: string | null;
  next_id: string | null;
  next: string | null;
  works: AgreementWork[];
}
export interface SentAgreement extends Agreement {
  document: AgreementText;
}
export interface DraftAgreement extends Agreement {
  document: null;
  others: Omit<AgreementWork, "artist" | "agreed_price_minor" | "artist_share_bps" | "returned_on">[];
  fixed_clauses: Clause[];
  problems: string[];
}

export const STATE_LABELS = {
  draft: "Draft",
  sent: "Waiting for a signature",
  lapsed: "Link expired, not signed",
  declined: "Declined",
  upcoming: "Signed, not started",
  active: "Active",
  expiring: "Ends soon",
  expired: "Expired",
  ended: "Ended",
  replaced: "Replaced",
} as const;

export const percent = (bps: number) => `${bps / 100}%`;

export const term = (a: { starts_on: string; ends_on: string | null }) => (a.ends_on ? `${day(a.starts_on)} to ${day(a.ends_on)}` : `From ${day(a.starts_on)} until ended`);
