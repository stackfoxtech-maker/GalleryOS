import { Injectable } from "@nestjs/common";
import { Problem } from "../common/problem.js";
import { Db, type Tx } from "../db/db.service.js";
import { cityOf } from "../discovery/words.js";
import { profileLinks } from "../linkhub/links.service.js";
import { CARD, card, picture } from "../presence/cards.js";
import { openStatus } from "../presence/hours.js";
import type { Pin } from "../presence/pin.js";
import type { Place } from "../presence/public.service.js";

const PAGE = 24;
const SOON = 14; // days before the end that count as closing soon

/** What a card of a show needs from listed_shows (as `s`). */
export const SHOW = `s.slug, s.title, s.gallery_slug, s.gallery_name, s.verification_level, s.city, s.place->>'name' AS place_name, s.place->>'timezone' AS timezone, s.place->'pin' AS pin,
  s.starts_on::text, s.ends_on::text, s.opening_at, s.state, s.image_key, s.image_alt, s.ends_on - s.today AS days_left, s.opens_today`;

/** One show in a public list. Days are the venue's own; the opening is an instant with the venue's time zone beside it. */
export const showCard = (s: Record<string, any>) => ({
  slug: s.slug,
  title: s.title,
  gallery: { slug: s.gallery_slug, name: s.gallery_name, verified: s.verification_level >= 2 },
  city: s.city,
  place: s.place_name,
  timezone: s.timezone,
  pin: (s.pin ?? null) as Pin | null,
  starts_on: s.starts_on,
  ends_on: s.ends_on,
  opening_at: s.opening_at,
  state: s.state as "upcoming" | "open" | "past",
  days_left: s.state === "open" ? s.days_left : null,
  image: { thumb: picture(s.image_key, "thumb"), alt: s.image_alt },
});

/** Where a current show goes on the calendar: each show once. */
export function group(s: { state?: string; opens_today?: boolean | null; days_left?: number }): "today" | "closing" | "open" | "upcoming" {
  if (s.opens_today) return "today";
  if (s.state === "upcoming") return "upcoming";
  return s.days_left! <= SOON ? "closing" : "open";
}

/** S-PUB-08 and S-PUB-09, from the listed_show* views only. */
@Injectable()
export class PublicShowsService {
  constructor(private readonly db: Db) {}

  /** On now and coming, in groups; or those open on one day; or, a page at a time, the past ones. */
  calendar(f: { city: string | null; on: string | null; past: boolean; page: number }) {
    return this.db.tx({}, async (tx) => {
      const city = f.city && cityOf(f.city);
      const cities = (await tx.query("SELECT min(initcap(city)) AS name, count(*)::int AS n FROM listed_shows WHERE city IS NOT NULL AND (state = 'past') = $1 GROUP BY lower(city) ORDER BY 2 DESC, 1 LIMIT 100", [f.past])).rows;
      if (f.past) {
        const { rows } = await tx.query(`SELECT ${SHOW} FROM listed_shows s WHERE s.state = 'past' AND ($1::text IS NULL OR lower(s.city) = lower($1)) ORDER BY s.ends_on DESC, s.id LIMIT $2 OFFSET $3`, [city, PAGE + 1, (f.page - 1) * PAGE]);
        return { groups: [{ key: "past", shows: rows.slice(0, PAGE).map(showCard) }], more: rows.length > PAGE, cities };
      }
      // shortcut: the first 300 shows, soonest to end first; add pages per group when a city has more on.
      const { rows } = await tx.query(
        `SELECT ${SHOW} FROM listed_shows s WHERE ($1::text IS NULL OR lower(s.city) = lower($1))
            AND CASE WHEN $2::date IS NULL THEN s.state <> 'past' ELSE $2 BETWEEN s.starts_on AND s.ends_on END
          ORDER BY s.state = 'upcoming', CASE WHEN s.state = 'upcoming' THEN s.starts_on ELSE s.ends_on END, s.id LIMIT 300`,
        [city, f.on],
      );
      if (f.on) return { groups: rows.length ? [{ key: "on", shows: rows.map(showCard) }] : [], more: false, cities };
      const groups = (["today", "closing", "open", "upcoming"] as const).map((key) => ({ key, shows: rows.filter((s) => group(s) === key).map(showCard) }));
      return { groups: groups.filter((g) => g.shows.length), more: false, cities };
    });
  }

  show(slug: string) {
    return this.db.tx({}, async (tx) => {
      const s = (await tx.query(`SELECT s.id, s.place, s.statement, s.curator, s.credits, s.works_shown, coalesce(s.preview_on, s.starts_on)::text AS works_from, ${SHOW} FROM listed_shows s WHERE s.slug = $1`, [slug])).rows[0];
      if (!s) throw new Problem(404, "not_found", "Not found");
      const works = (await tx.query(`SELECT ${CARD} FROM listed_show_works WHERE show_id = $1 ORDER BY position, id`, [s.id])).rows;
      const images = (await tx.query("SELECT image_key, image_alt, credit, width_px, height_px FROM listed_show_images WHERE show_id = $1 ORDER BY sort_order, id", [s.id])).rows;
      const { timezone: _, ...place } = s.place as Place;
      return {
        ...showCard(s),
        curator: s.curator,
        statement: s.statement,
        credits: s.credits,
        venue: { name: place.name, address: place.address, city: place.city, pin: place.pin ?? null, status: s.state === "open" ? openStatus(s.place) : null },
        works_shown: s.works_shown,
        works_from: s.works_from,
        works: works.map(card),
        links: await profileLinks(tx, "show", slug),
        images: images.map((m) => ({ large: picture(m.image_key, "large"), alt: m.image_alt, credit: m.credit, width: m.width_px, height: m.height_px })),
      };
    });
  }

  gallery(slug: string) {
    return this.db.tx({}, async (tx) => {
      if (!(await tx.query("SELECT 1 FROM listed_galleries WHERE slug = $1", [slug])).rowCount) throw new Problem(404, "not_found", "Not found");
      return showsWhere(tx, "s.gallery_slug = $1", [slug], 200);
    });
  }
}

/** Shows that match: on now, then coming, then past ones, the latest first. */
export async function showsWhere(tx: Tx, condition: string, params: unknown[], limit: number) {
  const { rows } = await tx.query(
    `SELECT ${SHOW} FROM listed_shows s WHERE ${condition}
      ORDER BY array_position(ARRAY['open','upcoming','past'], s.state), CASE WHEN s.state = 'open' THEN s.ends_on WHEN s.state = 'upcoming' THEN s.starts_on END, s.ends_on DESC, s.id LIMIT ${limit}`,
    params,
  );
  return rows.map(showCard);
}
