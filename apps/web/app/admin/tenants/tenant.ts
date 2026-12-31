export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: string;
  status_reason: string | null;
  created_at: string;
  profile_state: string | null;
  profile_slug: string | null;
  city: string | null;
  verification_level: number;
  members: number;
  works: number;
  public_works: number;
  last_active: string | null;
  failed_emails: number;
  /** What is left of the setup. */
  setup: string[];
}

export const STATUS: Record<string, string> = { trial: "Trial", active: "Active", past_due: "Past due", suspended: "Suspended", closed: "Closed" };
export const LEVELS = ["Not checked", "Listing checked", "Verified", "Trusted seller"];
