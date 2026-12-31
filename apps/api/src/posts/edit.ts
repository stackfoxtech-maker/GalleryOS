import { mayDraft, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import type { Tx } from "../db/db.service.js";

const KEY = "marketing.post.publish";

/** S-MKT-07: anyone who drafts posts changes a draft; a published one only a publisher, and visitors then see that it was edited. */
export async function editPost(tx: Tx, id: string): Promise<void> {
  if (!(await mayDraft(tx, KEY))) await requirePermission(tx, KEY);
  const post = (await tx.query("SELECT status FROM posts WHERE id = $1 FOR UPDATE", [id])).rows[0];
  if (!post) throw new Problem(404, "not_found", "Not found");
  if (post.status === "removed") throw new Problem(409, "removed", "This post was removed");
  if (post.status !== "draft") {
    await requirePermission(tx, KEY);
    await tx.query("UPDATE posts SET edited_at = now() WHERE id = $1", [id]);
  }
}
