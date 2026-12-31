/** §6.9 support access, as the staff's and the gallery's pages both show it. */
export const SCOPES: Record<string, string> = {
  inventory: "Works, artists and shows",
  people: "Contacts, enquiries, holds and offers",
  sales: "Invoices, payments and reports",
  consignments: "Consignments, challans and payouts",
  publicity: "Public profile, posts and price lists",
  settings: "Settings, people and connections",
};
export const MINUTES: Record<number, string> = { 30: "30 minutes", 60: "1 hour", 240: "4 hours", 480: "8 hours", 1440: "24 hours" };
export const STATES = { requested: "Waiting for the owner", granted: "Allowed", active: "Active", ended: "Ended", declined: "Declined", withdrawn: "Withdrawn", lapsed: "Not answered in 7 days" };

export interface Grant {
  id: string;
  agent: string;
  scopes: string[];
  minutes: number;
  ticket: string;
  reason: string;
  emergency: boolean;
  requested_at: string;
  starts_at: string | null;
  ends_at: string | null;
  opened_at: string | null;
  revoked_at: string | null;
  state: keyof typeof STATES;
  /** How many requests they made. */
  requests: number;
}
export interface Logged {
  at: string;
  method: string;
  path: string;
}
export const seen = (scopes: string[]) => scopes.map((s) => SCOPES[s] ?? s).join("; ");
export const stateOf = (g: Grant) => (g.emergency && g.state === "requested" ? "Waiting for a second member of staff" : STATES[g.state]);
