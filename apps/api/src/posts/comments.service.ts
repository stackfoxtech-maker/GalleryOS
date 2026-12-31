import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { HELD, mentions, suspicious } from "../moderation/rules.js";

const PAGE = 30;
const NOT_FOUND = new Problem(404, "not_found", "Not found");
export const COMMENTS_FROM = ["everyone", "followers", "off"] as const;

/** S-PUB-15 "two-level comments", §12.10 "limit comments" and rate limits. */
@Injectable()
export class CommentsService {
  constructor(private readonly db: Db) {}

  /** The newest conversations first, each with its answers in order. */
  list(actor: Actor, postId: string, page: number) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const post = await this.post(tx, postId);
      const FIELDS = "id, parent_id, author, body, created_at AS at, gone, held, from_gallery, author_id = app_user() AS mine";
      const top = (await tx.query(`SELECT ${FIELDS} FROM listed_comments WHERE post_id = $1 AND parent_id IS NULL ORDER BY created_at DESC, id DESC LIMIT ${PAGE + 1} OFFSET $2`, [postId, (page - 1) * PAGE])).rows;
      const shown = top.slice(0, PAGE);
      // shortcut: up to 1,000 answers for a page of conversations; page them too when a post gets that many.
      const replies = (await tx.query(`SELECT ${FIELDS} FROM listed_comments WHERE post_id = $1 AND parent_id = ANY ($2) AND NOT gone ORDER BY created_at, id LIMIT 1000`, [postId, shown.map((c) => c.id)])).rows;
      const slugs = [...new Set([...shown, ...replies].flatMap((c) => mentions(c.body ?? "")))];
      const galleries = slugs.length ? (await tx.query("SELECT slug, name FROM listed_galleries WHERE slug = ANY ($1)", [slugs])).rows : [];
      return {
        comments: shown.map((c) => ({ ...c, replies: replies.filter((r) => r.parent_id === c.id) })),
        more: top.length > PAGE,
        mentions: Object.fromEntries(galleries.map((g) => [g.slug, g.name])) as Record<string, string>,
        may: await this.may(tx, actor, post),
        name: actor.userId ? await this.name(tx) : null,
      };
    });
  }

  add(actor: Actor, postId: string, input: { parent_id: string | null; name: string; body: string }) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const post = await this.post(tx, postId);
      const may = await this.may(tx, actor, post);
      if (may === "off") throw new Problem(403, "comments_off", "Comments are off for this post");
      if (may === "followers") throw new Problem(403, "followers_only", "Only followers can comment here", `Follow ${post.gallery_name} first`);
      const { recent, age } = (
        await tx.query("SELECT (SELECT count(*)::int FROM comments WHERE author_id = u.id AND created_at > now() - interval '10 minutes') AS recent, extract(epoch FROM now() - u.created_at)::float / 86400 AS age FROM users u WHERE u.id = app_user()")
      ).rows[0];
      if (recent >= (age < 1 ? 5 : 15)) throw new Problem(429, "too_many", "That is a lot of comments", "Wait a few minutes and try again");
      let parent: string | null = null;
      if (input.parent_id) {
        const p = (await tx.query("SELECT id, parent_id FROM listed_comments WHERE id = $1 AND post_id = $2 AND NOT gone AND NOT held", [input.parent_id, postId])).rows[0];
        if (!p) throw new Problem(404, "not_found", "The comment you answer is gone");
        parent = p.parent_id ?? p.id; // two levels: an answer to an answer joins the same conversation
      }
      const id = uuidv7();
      await tx.query("INSERT INTO comments (id, post_id, parent_id, author_id, author_name, body) VALUES ($1, $2, $3, app_user(), $4, $5)", [id, postId, parent, input.name, input.body]);
      const held = suspicious(input.body, age);
      if (held) await tx.query("SELECT hold_comment($1, $2, $3)", [id, HELD.severity, HELD.minutes]);
      return { id, held };
    });
  }

  /** Their own only. The words are wiped; a reported comment stays in its case, for as long as the law asks. */
  remove(actor: Actor, id: string) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const { rowCount } = await tx.query("UPDATE comments SET body = NULL, deleted_at = now() WHERE id = $1 AND author_id = app_user() AND deleted_at IS NULL", [id]);
      if (!rowCount) throw NOT_FOUND;
      return { id };
    });
  }

  /** Who may comment on a post, set by whoever publishes for the gallery. Not an edit of the post itself. */
  limit(actor: Actor, postId: string, from: (typeof COMMENTS_FROM)[number]) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "marketing.post.publish");
      const { rowCount } = await tx.query("UPDATE posts SET comments_from = $2, updated_at = now() WHERE id = $1 AND status <> 'removed'", [postId, from]);
      if (!rowCount) throw NOT_FOUND;
      await audit(tx, "post.comments", "post", postId, { from });
      return { id: postId };
    });
  }

  private async post(tx: Tx, id: string) {
    const post = (await tx.query("SELECT tenant_id, gallery_id, gallery_name, comments_from FROM listed_posts WHERE id = $1", [id])).rows[0];
    if (!post) throw NOT_FOUND;
    return post as { tenant_id: string; gallery_id: string; gallery_name: string; comments_from: (typeof COMMENTS_FROM)[number] };
  }

  private async may(tx: Tx, actor: Actor, post: { tenant_id: string; gallery_id: string; comments_from: string }): Promise<"yes" | "sign_in" | "followers" | "off"> {
    if (post.comments_from === "off") return "off";
    if (!actor.userId) return "sign_in";
    if (post.comments_from === "everyone") return "yes";
    const { rowCount } = await tx.query(
      "SELECT 1 FROM follows WHERE target_type = 'gallery' AND target_id = $1 UNION ALL SELECT 1 FROM memberships WHERE tenant_id = $2 AND user_id = app_user() AND status = 'active' LIMIT 1",
      [post.gallery_id, post.tenant_id],
    );
    return rowCount ? "yes" : "followers";
  }

  /** What they called themselves last time, or their account's name to start from. */
  private async name(tx: Tx): Promise<string> {
    const { rows } = await tx.query("SELECT coalesce((SELECT author_name FROM comments WHERE author_id = app_user() ORDER BY created_at DESC LIMIT 1), left(display_name, 60)) AS name FROM users WHERE id = app_user()");
    return rows[0]?.name ?? "";
  }
}
