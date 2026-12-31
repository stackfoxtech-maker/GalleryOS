import { Injectable } from "@nestjs/common";
import { hasPermission, mayDraft, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { requireFlag } from "../system/flags.js";
import type { AI_DECLARATIONS } from "../inventory/artworks.service.js";
import { picture } from "../presence/cards.js";
import { editPost } from "./edit.js";

const KEY = "marketing.post.publish";
const NOT_FOUND = new Problem(404, "not_found", "Not found");
const MAX = 20;

/** §12.2, the ones a gallery writes itself. */
export const POST_TYPES = ["new_works", "installation_view", "show_announcement", "sold"] as const;

export interface PostInput {
  type: (typeof POST_TYPES)[number];
  body: string | null;
  show_id: string | null;
  ai_declaration: (typeof AI_DECLARATIONS)[number];
}

/** S-MKT-07. shortcut: no short video yet; add it with a video pipeline. */
@Injectable()
export class PostsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, status: string) {
    return this.db.tx(actor, async (tx) => {
      await this.drafter(tx);
      const { rows } = await tx.query(
        `SELECT p.id, p.type, p.body, p.status, p.system_key IS NOT NULL AS system, p.publish_at, p.edited_at, p.likes, p.impressions, u.display_name AS author, s.title AS show,
                ARRAY(SELECT a.title FROM post_works w JOIN artworks a ON a.id = w.artwork_id WHERE w.post_id = p.id ORDER BY w.position LIMIT 3) AS works
           FROM posts p LEFT JOIN users u ON u.id = p.created_by LEFT JOIN exhibitions s ON s.id = p.show_id
          WHERE p.status = $1 ORDER BY coalesce(p.publish_at, p.created_at) DESC, p.id LIMIT 200`,
        [status],
      );
      return rows;
    });
  }

  /** A draft about one work or one show, with a caption from its record to start from (§12.6). */
  create(actor: Actor, from: { artwork_id: string | null; show_id: string | null }) {
    return this.db.tx(actor, async (tx) => {
      await this.drafter(tx);
      const work = from.artwork_id && (await tx.query("SELECT a.title, a.year_made, a.medium, a.status, r.name AS artist FROM artworks a JOIN artists r ON r.id = a.artist_id WHERE a.id = $1", [from.artwork_id])).rows[0];
      const show = from.show_id && (await tx.query("SELECT title, curator FROM exhibitions WHERE id = $1 AND cancelled_at IS NULL", [from.show_id])).rows[0];
      if (!work && !show) throw NOT_FOUND;
      const body = work ? `${[`${work.title} by ${work.artist}`, work.year_made].filter(Boolean).join(", ")}.${work.medium ? `\n${work.medium}` : ""}` : `${show.title}${show.curator ? `, curated by ${show.curator}` : ""}`;
      const id = uuidv7();
      await tx.query("INSERT INTO posts (id, tenant_id, type, body, show_id, created_by) VALUES ($1, app_tenant(), $2, $3, $4, app_user())", [
        id,
        work ? (work.status === "sold" ? "sold" : "new_works") : "show_announcement",
        body,
        from.show_id,
      ]);
      if (work) await tx.query("INSERT INTO post_works (tenant_id, post_id, artwork_id, position) VALUES (app_tenant(), $1, $2, 1)", [id, from.artwork_id]);
      await audit(tx, "post.create", "post", id);
      return { id };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await this.drafter(tx);
      const post = (await tx.query("SELECT id, type, body, show_id, ai_declaration, status, system_key IS NOT NULL AS system, publish_at, edited_at, comments_from, version FROM posts WHERE id = $1", [id])).rows[0];
      if (!post) throw NOT_FOUND;
      const works = await tx.query(
        `SELECT a.id, a.title, r.name AS artist, a.inventory_no, EXISTS (SELECT 1 FROM listed_works l WHERE l.id = a.id) AS listed
           FROM post_works w JOIN artworks a ON a.id = w.artwork_id JOIN artists r ON r.id = a.artist_id WHERE w.post_id = $1 ORDER BY w.position`,
        [id],
      );
      const images = await tx.query("SELECT id, storage_key, alt_text, credit FROM media WHERE subject_type = 'post' AND subject_id = $1 ORDER BY sort_order, id", [id]);
      const shows = await tx.query("SELECT id, title FROM exhibitions WHERE cancelled_at IS NULL ORDER BY starts_on DESC LIMIT 200");
      return {
        ...post,
        works: works.rows,
        images: images.rows.map(({ storage_key, ...m }) => ({ ...m, thumb: picture(storage_key, "thumb") })),
        shows: shows.rows,
        gallery_public: Boolean((await tx.query("SELECT 1 FROM listed_galleries WHERE tenant_id = app_tenant()")).rowCount),
        may_publish: await hasPermission(tx, KEY),
        limit: (await tx.query("SELECT effect, label, case_id FROM content_limits WHERE target_type = 'post' AND target_id = $1", [id])).rows[0] ?? null,
      };
    });
  }

  update(actor: Actor, id: string, version: number, input: PostInput) {
    return this.db.tx(actor, async (tx) => {
      await editPost(tx, id);
      if (input.show_id && !(await tx.query("SELECT 1 FROM exhibitions WHERE id = $1 AND cancelled_at IS NULL", [input.show_id])).rowCount) throw new Problem(400, "invalid_request", "The request is not valid", "show_id is not one of your shows");
      const { rowCount } = await tx.query("UPDATE posts SET type = $3, body = $4, show_id = $5, ai_declaration = $6, version = version + 1, updated_at = now() WHERE id = $1 AND version = $2 AND system_key IS NULL", [
        id,
        version,
        input.type,
        input.body,
        input.show_id,
        input.ai_declaration,
      ]);
      if (!rowCount) throw new Problem(409, "stale_version", "This post cannot be changed", "It was made by Gallery OS, or someone else changed it. Reload the page and look again");
      await audit(tx, "post.update", "post", id);
      return { id };
    });
  }

  tag(actor: Actor, id: string, artworkId: string, on: boolean) {
    return this.db.tx(actor, async (tx) => {
      await editPost(tx, id);
      if (on) {
        if (!(await tx.query("SELECT 1 FROM artworks WHERE id = $1 AND status <> 'archived'", [artworkId])).rowCount) throw NOT_FOUND;
        if ((await tx.query("SELECT count(*)::int AS n FROM post_works WHERE post_id = $1", [id])).rows[0].n >= MAX) throw new Problem(409, "too_many_works", `A post holds up to ${MAX} works`);
        await tx.query("INSERT INTO post_works (tenant_id, post_id, artwork_id, position) SELECT app_tenant(), $1, $2, coalesce(max(position), 0) + 1 FROM post_works WHERE post_id = $1 ON CONFLICT DO NOTHING", [id, artworkId]);
      } else {
        await tx.query("DELETE FROM post_works WHERE post_id = $1 AND artwork_id = $2", [id, artworkId]);
      }
      await audit(tx, on ? "post.tag" : "post.untag", "post", id, { artwork_id: artworkId });
      return { id };
    });
  }

  publish(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, KEY);
      const post = (await tx.query("SELECT status, show_id FROM posts WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!post) throw NOT_FOUND;
      if (post.status !== "draft") throw new Problem(409, "not_a_draft", "This post is not a draft");
      await requireFlag(tx, "posts");
      const { rowCount } = await tx.query("SELECT 1 FROM listed_post_works WHERE post_id = $1 UNION ALL SELECT 1 FROM listed_shows WHERE id = $2 LIMIT 1", [id, post.show_id]);
      if (!rowCount) throw new Problem(422, "not_ready", "This post cannot be published yet", "Tag a work or show that visitors can see: it needs a public page, and so does your gallery");
      await tx.query("UPDATE posts SET status = 'live', publish_at = now(), updated_at = now() WHERE id = $1", [id]);
      await audit(tx, "post.publish", "post", id);
      return { id };
    });
  }

  /** Drafts too. It leaves every feed at once, and its page is gone. */
  remove(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await editPost(tx, id);
      await tx.query("UPDATE posts SET status = 'removed', publish_at = coalesce(publish_at, now()), updated_at = now() WHERE id = $1", [id]);
      await audit(tx, "post.remove", "post", id);
      return { id };
    });
  }

  automatic(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await this.drafter(tx);
      return (await tx.query("SELECT auto_posts AS on FROM tenants WHERE id = app_tenant()")).rows[0] as { on: boolean };
    });
  }

  /** What is published while they are off is not announced later. */
  setAutomatic(actor: Actor, on: boolean) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, KEY);
      await tx.query("UPDATE tenants SET auto_posts = $1 WHERE id = app_tenant()", [on]);
      await audit(tx, on ? "post.automatic_on" : "post.automatic_off", "tenant", actor.tenantId!);
      return { on };
    });
  }

  private async drafter(tx: Tx) {
    if (!(await mayDraft(tx, KEY))) await requirePermission(tx, KEY);
  }
}
