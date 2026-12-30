export interface Enquiry {
  id: string;
  stage: keyof typeof STAGE_LABELS;
  message: string;
  channel: string;
  utm: { link_id?: string } | null;
  created_at: string;
  first_reply_at: string | null;
  contact: { id: string; name: string; email: string | null; phone: string | null };
  artwork: { id: string; title: string; slug: string; inventory_no: string } | null;
}

export const STAGE_LABELS = {
  new: "New",
  qualified: "Qualified",
  presented: "Presented",
  negotiating: "Negotiating",
  on_approval: "On approval",
  won: "Won",
  lost: "Lost",
} as const;

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
