import { hasPermission, mayDraft, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import type { Tx } from "../db/db.service.js";

/**
 * §6.5 "D": an intern prepares works for somebody else to finish. With such a grant of `key` they may change a work only
 * while it is a draft that was never published; its availability, price and publishing are for the others.
 */
export async function mayChangeWork(tx: Tx, key: "inventory.work.write" | "inventory.media.write" | "inventory.link.write", id: string): Promise<void> {
  if (await hasPermission(tx, key)) return;
  if (!(await mayDraft(tx, key))) return requirePermission(tx, key);
  const work = (await tx.query("SELECT status = 'draft' AND published_at IS NULL AS open FROM artworks WHERE id = $1 FOR SHARE", [id])).rows[0];
  if (work && !work.open) throw new Problem(403, "drafts_only", "You can change works only while they are drafts", "Ask someone who may edit works");
}

/** The same for the availability they send along. */
export async function mayWriteStatus(tx: Tx, status: string): Promise<void> {
  if (await hasPermission(tx, "inventory.work.write")) return;
  if (!(await mayDraft(tx, "inventory.work.write"))) return requirePermission(tx, "inventory.work.write");
  if (status !== "draft") throw new Problem(403, "drafts_only", "You can save works as drafts", "Someone else sets the availability and publishes them");
}
