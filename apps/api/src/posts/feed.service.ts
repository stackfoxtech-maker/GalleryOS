import { Injectable } from "@nestjs/common";
import { Problem } from "../common/problem.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { GALLERY, galleryCard } from "../discovery/discovery.service.js";
import { cityOf } from "../discovery/words.js";
import { SHOW, showCard } from "../exhibitions/public-shows.service.js";
import { CARD, card, picture } from "../presence/cards.js";
import { rank, reason, type Candidate, type Reason } from "./rank.js";

const PAGE = 10;
const NOT_FOUND = new Problem(404, "not_found", "Not found");
export const TABS = ["foryou", "following", "nearby"] as const;
export const FOLLOWED = ["gallery", "artist", "show"] as const;
export const REACTIONS = ["like", "save", "hide"] as const;
export type Followed = (typeof FOLLOWED)[number];

/** Where each kind of target gets its id, from its public address. */
const TARGET: Record<Followed, string> = {
  gallery: "SELECT id FROM listed_galleries WHERE slug = $1",
  artist: "SELECT identity_id AS id FROM listed_artists WHERE slug = $1 LIMIT 1",
  show: "SELECT id FROM listed_shows WHERE slug = $1",
};

const POST = "p.id, p.type, p.body, p.ai_declaration, p.publish_at, p.edited_at, p.likes, p.comment_count, p.label, p.show_id, p.gallery_id, p.gallery_slug, p.gallery_name, p.city, p.verification_level, p.logo_key";

export interface FeedFilter {
  tab: (typeof TABS)[number];
  city: string | null;
  no_ai: boolean;
  /** The moment the feed was opened, how many posts were read since, and the order saved then, so later pages carry on from the first. */
  cursor: { at: Date; offset: number; order: string | null } | null;
}

/** S-PUB-14 and S-PUB-15, from the listed_* views only; the actor is empty for a visitor. */
@Injectable()
export class FeedService {
  constructor(private readonly db: Db) {}

  feed(actor: Actor, f: FeedFilter) {
    return this.db.tx(actor, async (tx) => {
      const at = f.cursor?.at ?? ((await tx.query("SELECT date_trunc('milliseconds', now()) AS at")).rows[0].at as Date);
      const offset = f.cursor?.offset ?? 0;
      const { rows, more, order } = f.tab === "foryou" ? await this.forYou(tx, actor, f, at, offset) : { ...(await this.latest(tx, f, at, offset)), order: null };
      const posts = await this.fill(tx, actor, rows, 4);
      if (actor.userId && rows.length) await tx.query("SELECT posts_shown($1)", [rows.map((r) => r.id)]);
      return {
        posts: posts.map((p, i) => ({ ...p, reason: rows[i]!.reason })),
        next: more ? `${at.getTime()}.${offset + PAGE}${order ? `.${order}` : ""}` : null,
        suggested: offset === 0 ? await this.suggested(tx, f.city) : [],
      };
    });
  }

  /** shortcut: ranks the newest 500 posts on every read; keep timelines in Redis (§12.5) when that is over 300 ms. */
  private async forYou(tx: Tx, actor: Actor, f: FeedFilter, at: Date, offset: number) {
    // An order that was deleted after a day, or saved before they signed in, is not found: then the feed is ranked again.
    const saved = f.cursor?.order ? ((await tx.query("SELECT post_ids FROM feed_orders WHERE id = $1", [f.cursor.order])).rows[0]?.post_ids as string[] | undefined) : undefined;
    const ids = saved?.slice(offset, offset + PAGE);
    const { rows } = await tx.query(
      `SELECT ${POST}, p.followers, p.impressions, p.comment_count AS comments, p.save_count AS saves, coalesce(lower(p.city) = lower($3) OR lower(p.show_city) = lower($3), false) AS local, fg.target_id IS NOT NULL AS follows_gallery,
              (SELECT w.artist_name FROM listed_post_works w JOIN follows a ON a.target_type = 'artist' AND a.target_id = w.identity_id AND NOT a.muted WHERE w.post_id = p.id LIMIT 1) AS follows_artist,
              EXISTS (SELECT 1 FROM follows s WHERE s.target_type = 'show' AND s.target_id = p.show_id AND NOT s.muted) AS follows_show,
              EXISTS (SELECT 1 FROM post_seen v WHERE v.post_id = p.id AND v.seen_at < $1) AS seen
         FROM listed_posts p LEFT JOIN follows fg ON fg.target_type = 'gallery' AND fg.target_id = p.gallery_id
        WHERE p.publish_at <= $1 AND NOT (p.ai_labelled AND $2) AND NOT coalesce(fg.muted, false) AND NOT p.restricted AND ${SHOWN} AND ($4::uuid[] IS NULL OR p.id = ANY ($4)) ORDER BY p.publish_at DESC, p.id LIMIT 500`,
      [at, f.no_ai, f.city && cityOf(f.city), ids ?? null],
    );
    const liked = new Map(
      (
        await tx.query(
          "SELECT p.gallery_id AS id, count(*)::int AS n FROM reactions r JOIN listed_posts p ON p.id = r.target_id WHERE r.target_type = 'post' AND r.kind = 'like' AND r.created_at BETWEEN $1::timestamptz - interval '90 days' AND $1 GROUP BY 1",
          [at],
        )
      ).rows.map((r) => [r.id as string, r.n as number]),
    );
    const candidates = rows.map((r) => ({ ...r, author: r.gallery_id, published: r.publish_at, trust: r.verification_level, liked: liked.get(r.gallery_id) ?? 0 }) as Candidate & Record<string, any>);
    const ranked = saved ? [] : rank(candidates, at);
    const page = ids ? ids.flatMap((id) => candidates.find((c) => c.id === id) ?? []) : ranked.slice(offset, offset + PAGE);
    const more = (saved ?? ranked).length > offset + PAGE;
    let order = saved ? f.cursor!.order : null;
    if (more && !order) {
      order = uuidv7();
      await tx.query("INSERT INTO feed_orders (id, user_id, post_ids) VALUES ($1, $2, $3)", [order, actor.userId || null, ranked.map((r) => r.id)]);
    }
    return { rows: page.map((r) => ({ ...r, reason: because(reason(r), r, f.city) }) as Record<string, any>), more, order };
  }

  /** Following: strictly the newest first, nothing added (§12.3). Nearby: the same for one city. */
  private async latest(tx: Tx, f: FeedFilter, at: Date, offset: number) {
    const which =
      f.tab === "nearby"
        ? "(lower(p.city) = lower($3) OR lower(p.show_city) = lower($3))"
        : `$3::text IS NULL AND EXISTS (SELECT 1 FROM follows x WHERE NOT x.muted AND ((x.target_type = 'gallery' AND x.target_id = p.gallery_id) OR (x.target_type = 'show' AND x.target_id = p.show_id)
             OR (x.target_type = 'artist' AND EXISTS (SELECT 1 FROM listed_post_works w WHERE w.post_id = p.id AND w.identity_id = x.target_id))))`;
    const { rows } = await tx.query(
      `SELECT ${POST} FROM listed_posts p LEFT JOIN follows fg ON fg.target_type = 'gallery' AND fg.target_id = p.gallery_id
        WHERE p.publish_at <= $1 AND NOT (p.ai_labelled AND $2) AND NOT coalesce(fg.muted, false) AND NOT p.restricted AND ${SHOWN} AND ${which} ORDER BY p.publish_at DESC, p.id DESC LIMIT ${PAGE + 1} OFFSET $4`,
      [at, f.no_ai, f.tab === "nearby" && f.city ? cityOf(f.city) : null, offset],
    );
    return { rows: rows.slice(0, PAGE).map((r) => ({ ...r, reason: null }) as Record<string, any>), more: rows.length > PAGE };
  }

  post(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const { rows } = await tx.query(`SELECT ${POST} FROM listed_posts p WHERE p.id = $1`, [id]);
      if (!rows[0]) throw NOT_FOUND;
      return (await this.fill(tx, actor, rows, 20))[0]!;
    });
  }

  galleryPosts(actor: Actor, slug: string, page: number) {
    return this.db.tx(actor, async (tx) => {
      const gallery = (await tx.query(TARGET.gallery, [slug])).rows[0];
      if (!gallery) throw NOT_FOUND;
      const { rows } = await tx.query(`SELECT ${POST} FROM listed_posts p WHERE p.gallery_id = $1 AND NOT p.restricted ORDER BY p.publish_at DESC, p.id DESC LIMIT ${PAGE + 1} OFFSET $2`, [gallery.id, (page - 1) * PAGE]);
      return { posts: await this.fill(tx, actor, rows.slice(0, PAGE), 4), more: rows.length > PAGE };
    });
  }

  /** Turns rows of listed_posts into what a card shows, in the same order. */
  private async fill(tx: Tx, actor: Actor, rows: Record<string, any>[], works: number) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const tagged = (await tx.query(`SELECT post_id, ${CARD}, count(*) OVER (PARTITION BY post_id)::int AS tagged, row_number() OVER (PARTITION BY post_id ORDER BY position, id)::int AS n FROM listed_post_works WHERE post_id = ANY ($1) ORDER BY n`, [ids])).rows;
    const images = (await tx.query("SELECT post_id, image_key, image_alt, credit, width_px, height_px FROM listed_post_images WHERE post_id = ANY ($1) ORDER BY sort_order, id", [ids])).rows;
    const shows = (await tx.query(`SELECT s.id, ${SHOW} FROM listed_shows s WHERE s.id = ANY ($1)`, [rows.map((r) => r.show_id).filter(Boolean)])).rows;
    const mine = actor.userId
      ? {
          reacted: new Set((await tx.query("SELECT kind || target_id AS key FROM reactions WHERE target_type = 'post' AND target_id = ANY ($1)", [ids])).rows.map((r) => r.key)),
          follows: new Set((await tx.query("SELECT target_id FROM follows WHERE target_type = 'gallery' AND target_id = ANY ($1)", [rows.map((r) => r.gallery_id)])).rows.map((r) => r.target_id)),
        }
      : null;
    return rows.map((p) => {
      const own = tagged.filter((w) => w.post_id === p.id);
      const show = shows.find((s) => s.id === p.show_id);
      return {
        id: p.id,
        type: p.type,
        body: p.body,
        ai: p.ai_declaration,
        published_at: p.publish_at,
        edited: p.edited_at !== null,
        likes: p.likes,
        comments: p.comment_count,
        label: p.label,
        gallery: { slug: p.gallery_slug, name: p.gallery_name, city: p.city, verified: p.verification_level >= 2, logo: picture(p.logo_key, "thumb") },
        images: images.filter((m) => m.post_id === p.id).map((m) => ({ large: picture(m.image_key, "large"), alt: m.image_alt, credit: m.credit, width: m.width_px, height: m.height_px })),
        works: own.slice(0, works).map(card),
        works_total: own[0]?.tagged ?? 0,
        show: show ? showCard(show) : null,
        me: mine && { liked: mine.reacted.has(`like${p.id}`), saved: mine.reacted.has(`save${p.id}`), following: mine.follows.has(p.gallery_id) },
      };
    });
  }

  /** The "galleries to follow" strip: good profiles they neither follow nor blocked, nearby ones first. */
  private async suggested(tx: Tx, city: string | null) {
    const { rows } = await tx.query(
      `SELECT ${GALLERY} FROM listed_galleries g WHERE g.state <> 'unclaimed' AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.target_type = 'gallery' AND f.target_id = g.id)
          AND NOT EXISTS (SELECT 1 FROM reactions r WHERE r.target_type = 'gallery' AND r.target_id = g.id) ORDER BY coalesce(lower(g.city) = lower($1), false) DESC, g.quality_score DESC, g.id LIMIT 6`,
      [city && cityOf(city)],
    );
    return rows.map(galleryCard);
  }

  // --- follows and reactions -------------------------------------------------------------------------

  /** S-ACC-02: posts they saved that are still public, the last saved first. */
  savedPosts(actor: Actor, page: number) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const { rows } = await tx.query(
        `SELECT ${POST} FROM reactions r JOIN listed_posts p ON p.id = r.target_id WHERE r.target_type = 'post' AND r.kind = 'save' ORDER BY r.created_at DESC, p.id LIMIT ${PAGE + 1} OFFSET $1`,
        [(page - 1) * PAGE],
      );
      return { posts: await this.fill(tx, actor, rows.slice(0, PAGE), 4), more: rows.length > PAGE };
    });
  }

  /** Everything they follow and block that still has a public page. */
  following(actor: Actor) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const { rows } = await tx.query(
        `SELECT f.target_type AS type, t.slug, t.name, f.muted, false AS blocked FROM follows f JOIN LATERAL (
              SELECT g.slug, g.name FROM listed_galleries g WHERE f.target_type = 'gallery' AND g.id = f.target_id UNION ALL
              (SELECT a.slug, a.name FROM listed_artists a WHERE f.target_type = 'artist' AND a.identity_id = f.target_id LIMIT 1) UNION ALL
              SELECT s.slug, s.title FROM listed_shows s WHERE f.target_type = 'show' AND s.id = f.target_id) t ON true
         UNION ALL SELECT 'gallery', g.slug, g.name, false, true FROM reactions r JOIN listed_galleries g ON g.id = r.target_id WHERE r.target_type = 'gallery'
         ORDER BY 1, 3 LIMIT 1000`,
      );
      return rows as { type: Followed; slug: string; name: string; muted: boolean; blocked: boolean }[];
    });
  }

  async followState(actor: Actor, type: Followed, slug: string) {
    const target = await this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const id = await this.target(tx, type, slug);
      return (await tx.query("SELECT muted FROM follows WHERE target_type = $1 AND target_id = $2", [type, id])).rows[0];
    });
    return { following: Boolean(target), muted: target?.muted ?? false };
  }

  /** Following again un-mutes, and following a gallery one had blocked unblocks it. */
  follow(actor: Actor, type: Followed, slug: string, muted: boolean) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const id = await this.target(tx, type, slug);
      await tx.query("INSERT INTO follows (follower_id, target_type, target_id, muted) VALUES (app_user(), $1, $2, $3) ON CONFLICT (follower_id, target_type, target_id) DO UPDATE SET muted = EXCLUDED.muted", [type, id, muted]);
      if (type === "gallery") await tx.query("DELETE FROM reactions WHERE target_type = 'gallery' AND target_id = $1", [id]);
      return { following: true, muted };
    });
  }

  unfollow(actor: Actor, type: Followed, slug: string) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      await tx.query("DELETE FROM follows WHERE target_type = $1 AND target_id = $2", [type, await this.target(tx, type, slug)]);
      return { following: false, muted: false };
    });
  }

  react(actor: Actor, post: string, kind: (typeof REACTIONS)[number], on: boolean) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      if (!on) await tx.query("DELETE FROM reactions WHERE target_type = 'post' AND target_id = $1 AND kind = $2", [post, kind]);
      else {
        if (!(await tx.query("SELECT 1 FROM listed_posts WHERE id = $1", [post])).rowCount) throw NOT_FOUND;
        await tx.query("INSERT INTO reactions (user_id, target_type, target_id, kind) VALUES (app_user(), 'post', $1, $2) ON CONFLICT DO NOTHING", [post, kind]);
      }
      return { on };
    });
  }

  /** A blocked gallery never appears in their feed (S-PUB-14). */
  block(actor: Actor, slug: string, on: boolean) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const id = await this.target(tx, "gallery", slug);
      if (on) {
        await tx.query("DELETE FROM follows WHERE target_type = 'gallery' AND target_id = $1", [id]);
        await tx.query("INSERT INTO reactions (user_id, target_type, target_id, kind) VALUES (app_user(), 'gallery', $1, 'hide') ON CONFLICT DO NOTHING", [id]);
      } else await tx.query("DELETE FROM reactions WHERE target_type = 'gallery' AND target_id = $1", [id]);
      return { blocked: on };
    });
  }

  private async target(tx: Tx, type: Followed, slug: string): Promise<string> {
    const { rows } = await tx.query<{ id: string }>(TARGET[type], [slug]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0].id;
  }
}

/** Posts (`p`) this person has not hidden, by itself or with its gallery. Row-level security leaves only their own reactions. */
const SHOWN = "NOT EXISTS (SELECT 1 FROM reactions h WHERE h.kind = 'hide' AND ((h.target_type = 'post' AND h.target_id = p.id) OR (h.target_type = 'gallery' AND h.target_id = p.gallery_id)))";

function because(code: Reason, p: Record<string, any>, city: string | null) {
  const text = {
    follow_gallery: `You follow ${p.gallery_name}`,
    follow_artist: `You follow ${p.follows_artist}`,
    follow_show: "You follow this show",
    liked: `You liked posts by ${p.gallery_name}`,
    local: `It is in ${city}`,
    new: "It is new on Gallery OS",
  }[code];
  return { code, text };
}
