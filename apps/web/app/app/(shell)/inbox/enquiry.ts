export interface Enquiry {
  id: string;
  stage: keyof typeof STAGE_LABELS;
  message: string;
  channel: string;
  utm: { link_id?: string } | null;
  created_at: string;
  first_reply_at: string | null;
  contact: { id: string; name: string; email: string | null; phone: string | null; closed: boolean };
  artwork: { id: string; title: string; slug: string; inventory_no: string } | null;
}

/** MSG-004: a reply written once, with {name}, {work} and {gallery} filled in. */
export interface Template {
  id: string;
  name: string;
  body: string;
}
export const filled = (t: Template, names: { name: string; work: string | undefined; gallery: string }) =>
  t.body.replace(/\{(name|work|gallery)\}/g, (whole, key: "name" | "work" | "gallery") => names[key] || whole);

/** "5 hours", since a moment ago. */
export const waited = (iso: string) => {
  const hours = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
  return hours < 1 ? "Less than an hour" : hours < 48 ? `${hours} ${hours === 1 ? "hour" : "hours"}` : `${Math.floor(hours / 24)} days`;
};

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
