import { Problem } from "../common/problem.js";
import type { Tx } from "../db/db.service.js";

/**
 * ADM-008: what the platform can switch off for one gallery or for everyone; all are on until someone does. New
 * features join this list and ask requireFlag where they do something.
 */
export const FLAGS = {
  payment_links: { label: "Online payment links", stops: "No new links. Links that are out still take payments." },
  message_files: { label: "Files in messages", stops: "Messages go without files. Files already sent can still be opened." },
  record_files: { label: "Files with works, artists and contacts", stops: "No new ones. Those that are there can still be opened and removed." },
  posts: { label: "Publishing posts", stops: "Drafts can be written but not published. Posts that are out stay." },
  shared_documents: { label: "Documents sent by link", stops: "No new links by email. Documents can still be saved as PDF, and links that are out work." },
  work_links: { label: "Links and videos on works", stops: "No new ones. Those that are there stay." },
  new_galleries: { label: "New galleries", stops: "Nobody can create a gallery. For everyone only." },
} as const;
export type Flag = keyof typeof FLAGS;

/** In the current gallery, or `tenant`. */
export async function flagOn(tx: Tx, flag: Flag, tenant?: string): Promise<boolean> {
  return (await tx.query<{ on: boolean }>("SELECT flag_on($1, coalesce($2, app_tenant())) AS on", [flag, tenant ?? null])).rows[0]!.on;
}

/** 409, not 503: this is an answer for the person, and forms show it; a 5xx is a fault. */
export async function requireFlag(tx: Tx, flag: Flag): Promise<void> {
  if (!(await flagOn(tx, flag))) throw new Problem(409, "switched_off", `${FLAGS[flag].label}: off for now`, "Gallery OS switched this off. Try again later or ask support");
}
