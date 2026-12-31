import { Injectable } from "@nestjs/common";
import { slugify } from "../account/slug.js";
import { Problem } from "../common/problem.js";
import { Db, type Tx } from "../db/db.service.js";
import { SHOW, showCard, showsWhere } from "../exhibitions/public-shows.service.js";
import { CARD, card, picture } from "../presence/cards.js";
import { openStatus } from "../presence/hours.js";
import type { Area } from "../presence/pin.js";
import type { Place } from "../presence/public.service.js";
import { due, FIRST, HERO_MAX, MODULES, order, type Layout, type ModuleId, type Ref, type Slide } from "./layout.js";
import { rail } from "./rails.js";
import { blocked, categoryOf, cityOf } from "./words.js";

const PAGE = 24;
const ANY = { q: null, category: null, style: null, subject: null, price: null, size: null, orientation: null, city: null, artist: null, gallery: null, available: false, verified: false, no_ai: false, page: 1 };
const FILTERS = ["q", "category", "style", "subject", "price", "size", "orientation", "city", "artist", "gallery", "available", "verified", "no_ai"] as const;

/** H11 and the browse filter, in paise; only rupee prices fall in a band. */
export const PRICE_BANDS = { "under-25k": [0, 25_000_00], "25k-1l": [25_000_00, 100_000_00], "1l-5l": [100_000_00, 500_000_00], "over-5l": [500_000_00, null] } as const;
/** By the longer side, in mm. */
export const SIZES = { small: [0, 400], medium: [400, 1000], large: [1000, 1800], "extra-large": [1800, null] } as const;
export const ORIENTATIONS = ["portrait", "landscape", "square"] as const;
export const SORTS = ["recommended", "newest", "price-up", "price-down", "updated"] as const;
export const GALLERY_SORTS = ["recommended", "name"] as const;

export interface WorkFilter {
  q: string | null;
  category: string | null;
  style: string | null;
  subject: string | null;
  price: keyof typeof PRICE_BANDS | "on-request" | null;
  size: keyof typeof SIZES | null;
  orientation: (typeof ORIENTATIONS)[number] | null;
  city: string | null;
  /** The address of one artist or gallery. */
  artist: string | null;
  gallery: string | null;
  available: boolean;
  verified: boolean;
  /** Without works that the gallery or a moderator says were made with AI (DIG-008). */
  no_ai: boolean;
  sort: (typeof SORTS)[number];
  page: number;
}

export interface GalleryFilter {
  q: string | null;
  city: string | null;
  specialism: string | null;
  verified: boolean;
  open: boolean;
  step_free: boolean;
  /** Only galleries with a place in this part of the map. */
  area: Area | null;
  /** Also give the pin of every match, not only of this page. */
  map: boolean;
  sort: (typeof GALLERY_SORTS)[number];
  page: number;
}

/** Works, artists, galleries and shows whose names sound like the search, in Hindi or another spelling (DSC-002). */
const SOUNDS = (param: string) => `sounds LIKE ALL (sound_words(${param}))`;

/** `%` and `_` are what people typed, not wildcards. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

const ORDER: Record<WorkFilter["sort"], string> = {
  // Quality and freshness in equal parts, a month halving the second; works that can be bought first.
  recommended: "(status = 'available') DESC, quality_score / 100.0 + exp(-extract(epoch FROM now() - published_at) / 86400 / 43) DESC, id",
  newest: "published_at DESC, id",
  // S-PUB-02: price sort places "on request" last.
  "price-up": "price_minor ASC NULLS LAST, id",
  "price-down": "price_minor DESC NULLS LAST, id",
  updated: "updated_at DESC, id",
};

type Counted = "category" | "style" | "subject" | "price" | "city";
/** The conditions of a filter, leaving out `except` for counting that filter's own choices. */
function where(f: WorkFilter, except?: Counted) {
  const params: unknown[] = [];
  const p = (value: unknown) => `$${params.push(value)}`;
  const parts = ["true"];
  if (f.q) {
    const category = categoryOf(f.q);
    const q = p(like(f.q));
    parts.push(`(title ILIKE ${q} OR artist_name ILIKE ${q} OR medium ILIKE ${q} OR gallery_name ILIKE ${q} OR replace(style, '_', ' ') ILIKE ${q} OR replace(subject, '_', ' ') ILIKE ${q} OR ${SOUNDS(p(f.q))}${category ? ` OR category = ${p(category)}` : ""})`);
  }
  if (f.category && except !== "category") parts.push(`category = ${p(f.category)}`);
  if (f.style && except !== "style") parts.push(`style = ${p(f.style)}`);
  if (f.subject && except !== "subject") parts.push(`subject = ${p(f.subject)}`);
  if (f.city && except !== "city") parts.push(`lower(city) = lower(${p(cityOf(f.city))})`);
  if (f.price && except !== "price") {
    if (f.price === "on-request") parts.push("status = 'available' AND price_minor IS NULL");
    else {
      const [from, to] = PRICE_BANDS[f.price];
      parts.push(`currency = 'INR' AND price_minor >= ${p(from)}${to === null ? "" : ` AND price_minor < ${p(to)}`}`);
    }
  }
  if (f.size) {
    const [from, to] = SIZES[f.size];
    parts.push(`greatest(height_mm, width_mm) >= ${p(from)}${to === null ? "" : ` AND greatest(height_mm, width_mm) < ${p(to)}`}`);
  }
  if (f.orientation) parts.push({ square: "abs(height_mm - width_mm) <= 0.02 * height_mm", portrait: "height_mm > 1.02 * width_mm", landscape: "width_mm > 1.02 * height_mm" }[f.orientation]);
  if (f.artist) parts.push(`artist_slug = ${p(f.artist)}`);
  if (f.gallery) parts.push(`gallery_slug = ${p(f.gallery)}`);
  if (f.available) parts.push("status = 'available'");
  if (f.verified) parts.push("verification_level >= 2");
  if (f.no_ai) parts.push("NOT ai_labelled");
  return { sql: parts.join(" AND "), params };
}

/** One gallery in a list. */
export const galleryCard = (g: Record<string, any>) => ({
  slug: g.slug,
  name: g.name,
  city: g.city,
  claimed: g.state !== "unclaimed",
  verified: g.verification_level >= 2,
  specialisms: g.specialisms,
  works: g.works,
  image: picture(g.cover_key ?? g.logo_key, "thumb"),
  show: g.show,
  status: g.by_appointment ? { open: false, text: "By appointment" } : firstOpen(g.places),
});

/** The places of a gallery that the map can show. */
const pinsOf = (g: Record<string, any>, area: Area | null) =>
  (g.places as Place[]).flatMap(({ name, address, pin }) =>
    address && pin && (!area || (pin.lat >= area[0] && pin.lng >= area[1] && pin.lat <= area[2] && pin.lng <= area[3])) ? [{ ...pin, place: name }] : [],
  );

/** Open when any of its places is; otherwise what the first one says. */
function firstOpen(places: Place[]) {
  const all = places.filter((l) => l.address).map((l) => openStatus(l));
  return all.find((s) => s?.open) ?? all[0] ?? null;
}

export const GALLERY = `slug, name, city, state, verification_level, specialisms, cover_key, logo_key, places, by_appointment, quality_score,
  (SELECT count(*)::int FROM listed_works w WHERE w.gallery_id = g.id) AS works,
  (SELECT jsonb_build_object('slug', s.slug, 'title', s.title) FROM listed_shows s WHERE s.tenant_id = g.tenant_id AND s.state = 'open' ORDER BY s.ends_on, s.id LIMIT 1) AS show`;

/** S-PUB-01, 02, 04 and 13: everything a visitor finds, from the listed_* views only. */
@Injectable()
export class DiscoveryService {
  constructor(private readonly db: Db) {}

  works(f: WorkFilter) {
    return this.db.tx({}, async (tx) => {
      const { sql, params } = where(f);
      const { rows } = await tx.query(`SELECT ${CARD} FROM listed_works WHERE ${sql} ORDER BY ${ORDER[f.sort]} LIMIT ${PAGE} OFFSET $${params.length + 1}`, [...params, (f.page - 1) * PAGE]);
      const total = (await tx.query(`SELECT count(*)::int AS n FROM listed_works WHERE ${sql}`, params)).rows[0].n as number;
      return { works: rows.map(card), total, more: total > f.page * PAGE, facets: await this.facets(tx, f), relax: total ? [] : await this.relax(tx, f) };
    });
  }

  /** DSC-019: which single filter to leave out, and how many works that gives; the most first. */
  private async relax(tx: Tx, f: WorkFilter) {
    const out: { filter: string; n: number }[] = [];
    for (const filter of FILTERS.filter((name) => f[name])) {
      const { sql, params } = where({ ...f, [filter]: ANY[filter] });
      const n = (await tx.query(`SELECT count(*)::int AS n FROM listed_works WHERE ${sql}`, params)).rows[0].n as number;
      if (n) out.push({ filter, n });
    }
    return out.sort((a, b) => b.n - a.n);
  }

  /** How many works each choice would leave. */
  private async facets(tx: Tx, f: WorkFilter) {
    const count = async (except: Counted, value: string) => {
      const { sql, params } = where(f, except);
      return (await tx.query(`SELECT ${value} AS value, count(*)::int AS n FROM listed_works WHERE ${sql} GROUP BY 1 HAVING ${value} IS NOT NULL ORDER BY 2 DESC, 1 LIMIT 50`, params)).rows as { value: string; n: number }[];
    };
    const band = Object.entries(PRICE_BANDS).map(([key, [from, to]]) => `WHEN currency = 'INR' AND price_minor >= ${from}${to === null ? "" : ` AND price_minor < ${to}`} THEN '${key}'`).join(" ");
    return {
      category: await count("category", "category"),
      style: await count("style", "style"),
      subject: await count("subject", "subject"),
      price: await count("price", `CASE ${band} WHEN status = 'available' AND price_minor IS NULL THEN 'on-request' END`),
      city: await count("city", "initcap(city)"),
    };
  }

  galleries(f: GalleryFilter) {
    return this.db.tx({}, (tx) => this.findGalleries(tx, f));
  }

  private async findGalleries(tx: Tx, f: GalleryFilter) {
    const { rows } = await tx.query(
      `SELECT ${GALLERY} FROM listed_galleries g
        WHERE ($1::text IS NULL OR name ILIKE $1 OR ${SOUNDS("$6")} OR EXISTS (SELECT 1 FROM unnest(specialisms) s WHERE s ILIKE $1)) AND ($2::text IS NULL OR lower(city) = lower($2))
          AND ($3::text IS NULL OR $3 = ANY (specialisms)) AND (NOT $4 OR verification_level >= 2)
          AND (NOT $5 OR EXISTS (SELECT 1 FROM jsonb_array_elements(places) l WHERE l->'access' ? 'step_free'))
          AND ($7::float8[] IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(places) l WHERE l->>'address' <> ''
            AND (l->'pin'->>'lat')::float8 BETWEEN $7[1] AND $7[3] AND (l->'pin'->>'lng')::float8 BETWEEN $7[2] AND $7[4]))
        ORDER BY ${f.sort === "name" ? "lower(name)" : "quality_score DESC, lower(name)"}, id LIMIT 2000`,
      [f.q && like(f.q), f.city && cityOf(f.city), f.specialism, f.verified, f.step_free, f.q, f.area],
    );
    // "Open now" depends on each place's own clock and holidays, so it is decided here.
    // shortcut: every match is read for each page; store the next change of state when a city passes 2,000 galleries.
    // shortcut: no spatial index (PostGIS) either; it is worth it when places are looked up without reading every match.
    const all = rows.map((row) => ({ row, item: galleryCard(row) })).filter((g) => !f.open || g.item.status?.open);
    const pins = f.map ? { pins: all.flatMap(({ row, item }) => pinsOf(row, f.area).map((p) => ({ ...p, slug: item.slug, name: item.name, status: item.status?.text ?? null }))) } : {};
    return { galleries: all.slice((f.page - 1) * PAGE, f.page * PAGE).map((g) => g.item), total: all.length, more: all.length > f.page * PAGE, ...pins, ...(await this.places(tx)) };
  }

  /** The cities and specialisms there are, with how many galleries; the directory's choices and landing pages. */
  private async places(tx: Tx) {
    const cities = (await tx.query("SELECT min(initcap(city)) AS name, count(*)::int AS n FROM listed_galleries WHERE city IS NOT NULL GROUP BY lower(city) ORDER BY 2 DESC, 1 LIMIT 100")).rows;
    const specialisms = (await tx.query("SELECT s AS name, count(*)::int AS n FROM listed_galleries, unnest(specialisms) s GROUP BY s ORDER BY 2 DESC, 1 LIMIT 100")).rows;
    const named = (list: { name: string; n: number }[]) => list.map((v) => ({ ...v, slug: slugify(v.name) }));
    return { cities: named(cities), specialisms: named(specialisms) };
  }

  /** §11.4 a city's page, or a specialism in a city; none with fewer than 3 galleries. */
  landing(citySlug: string, specialismSlug: string | null, page: number) {
    return this.db.tx({}, async (tx) => {
      const { cities, specialisms } = await this.places(tx);
      const city = cities.find((c) => c.slug === citySlug)?.name;
      const specialism = specialismSlug ? specialisms.find((s) => s.slug === specialismSlug)?.name : null;
      const found = city && specialism !== undefined ? await this.findGalleries(tx, { q: null, city, specialism, verified: false, open: false, step_free: false, area: null, map: false, sort: "recommended", page }) : null;
      if (!found || found.total < 3) throw new Problem(404, "not_found", "Not found");
      return { city, specialism, ...found };
    });
  }

  home(city: string | null) {
    return this.db.tx({}, async (tx) => this.compose(tx, (await tx.query("SELECT home_layout() AS l")).rows[0].l ?? FIRST, city, new Date()));
  }

  /** §9.2: the home page as an ordered list of modules, as an editor laid it out; one below its minimum is left out. `at` decides which hero slides are due. */
  async compose(tx: Tx, layout: Layout, city: string | null, at: Date) {
    const near = city ? cityOf(city).toLowerCase() : null;
    const ids = (refs: Ref[], type: Ref["type"]) => refs.filter((r) => r.type === type).map((r) => r.id);
    const out = { works: ids(layout.excluded, "work"), shows: ids(layout.excluded, "show"), galleries: ids(layout.excluded, "gallery") };
    const taken = new Set<string>();
    const works = async (condition: string, order: string) =>
      (await tx.query(`SELECT ${CARD} FROM listed_works WHERE status = 'available' AND image_key IS NOT NULL AND ${condition} AND id <> ALL ($1) AND gallery_id <> ALL ($2) ORDER BY ${order} LIMIT 200`, [out.works, out.galleries])).rows as any[];
    const picks = async (condition: string, order: string) => rail(await works(condition, order), taken)?.map(card) ?? [];

    // Each module's reason and items; the smallest number of items worth showing is 1 unless `min` says more.
    const make: Record<ModuleId, () => Promise<{ type: string; reason?: string | null; items: unknown[]; min?: number }>> = {
      H2: async () => {
        const items = (await tx.query("SELECT category AS value, count(*)::int AS n FROM listed_works WHERE category <> 'other' GROUP BY 1 ORDER BY array_position($1::text[], category), 2 DESC, 1", [layout.categories])).rows;
        return { type: "categories", items };
      },
      H3: async () => ({ type: "hero", items: await this.hero(tx, layout.hero.filter((s) => due(s, at, near))) }),
      H4: async () => ({ type: "works", items: await picks("published_at > now() - interval '7 days'", "published_at DESC, id") }),
      H5: async () => {
        const kept = "s.id <> ALL ($1) AND s.gallery_slug NOT IN (SELECT g.slug FROM listed_galleries g WHERE g.id = ANY ($2))";
        const shows = await showsWhere(tx, `(s.state = 'open' OR (s.state = 'upcoming' AND s.starts_on <= s.today + 30)) AND ${kept}`, [out.shows, out.galleries], 200);
        const pinned = ids(layout.pins, "show");
        const slugs = (await tx.query<{ slug: string }>("SELECT s.slug FROM listed_shows s WHERE s.id = ANY ($1) AND s.state <> 'past' ORDER BY array_position($1::uuid[], s.id)", [pinned])).rows.map((r) => r.slug);
        const chosen = slugs.length ? await showsWhere(tx, `s.slug = ANY ($3) AND ${kept}`, [out.shows, out.galleries, slugs], 50) : [];
        chosen.sort((a, b) => slugs.indexOf(a.slug) - slugs.indexOf(b.slug));
        const local = shows.filter((s) => near && s.city?.toLowerCase() === near);
        const all = [...new Map([...chosen, ...local, ...shows].map((s) => [s.slug, s])).values()];
        return { type: "shows", reason: local.length && !chosen.length ? `Starting with ${city}` : null, items: all.slice(0, 12), min: 4 };
      },
      H6: async () => {
        const { rows } = await tx.query(
          `SELECT ${GALLERY} FROM listed_galleries g WHERE verification_level >= 2 AND id <> ALL ($2)
            ORDER BY array_position($3::uuid[], id), (lower(city) = $1) DESC NULLS LAST, quality_score DESC, id LIMIT 12`,
          [near, out.galleries, ids(layout.pins, "gallery")],
        );
        return { type: "galleries", reason: near ? `Starting with ${city}` : null, items: rows.map(galleryCard), min: 4 };
      },
      H7: async () => ({ type: "works", reason: "Most saved and asked about in the last two weeks", items: await picks("heat > 0", "heat DESC, published_at DESC, id") }),
      H11: async () => {
        const { price } = await this.facets(tx, { ...ANY, available: true, sort: "newest" });
        return { type: "prices", items: Object.keys(PRICE_BANDS).flatMap((key) => price.filter((b) => b.value === key)) };
      },
    };
    const modules: { type: string; id: string; title: string; reason: string | null; items: unknown[] }[] = [];
    for (const id of order(layout)) {
      const { type, reason, items, min } = await make[id]();
      if (items.length >= (min ?? 1)) modules.push({ type, id, title: MODULES[id], reason: reason ?? null, items });
    }
    return { modules, cities: (await this.places(tx)).cities };
  }

  /** H3: the first 5 slides whose show or gallery is public. A show that has ended is not news. */
  private async hero(tx: Tx, slides: Slide[]) {
    const ids = slides.map((s) => s.id);
    if (!ids.length) return [];
    const shows = (await tx.query(`SELECT s.id, ${SHOW} FROM listed_shows s WHERE s.id = ANY ($1) AND s.state <> 'past'`, [ids])).rows;
    const galleries = (await tx.query("SELECT id, slug, name, city, verification_level, coalesce(cover_key, logo_key) AS image_key, cover_alt AS image_alt FROM listed_galleries WHERE id = ANY ($1)", [ids])).rows;
    return slides
      .flatMap<unknown>((slide) => {
        const show = shows.find((s) => s.id === slide.id);
        const gallery = galleries.find((g) => g.id === slide.id);
        const image = (r: { image_key: string | null; image_alt: string | null }) => ({ large: picture(r.image_key, "large"), alt: r.image_alt });
        if (show) return [{ kind: "show", headline: slide.headline, image: image(show), show: showCard(show) }];
        if (gallery) return [{ kind: "gallery", headline: slide.headline, image: image(gallery), gallery: { slug: gallery.slug, name: gallery.name, city: gallery.city, verified: gallery.verification_level >= 2 } }];
        return [];
      })
      .slice(0, HERO_MAX);
  }

  /** S-PUB-13: works, artists, galleries and shows for one query, with close names when there is nothing. */
  search(q: string) {
    return this.db.tx({}, async (tx) => {
      const { sql, params } = where({ ...ANY, q, sort: "recommended" });
      const works = (await tx.query(`SELECT ${CARD} FROM listed_works WHERE ${sql} ORDER BY ${ORDER.recommended} LIMIT 9`, params)).rows;
      const artists = (await tx.query(`SELECT slug, min(name) AS name, sum(works)::int AS works, string_agg(DISTINCT gallery_name, ', ') AS galleries FROM listed_artists WHERE name ILIKE $1 OR ${SOUNDS("$2")} GROUP BY slug ORDER BY 3 DESC, 2 LIMIT 20`, [like(q), q])).rows;
      const galleries = (
        await tx.query(`SELECT ${GALLERY} FROM listed_galleries g WHERE name ILIKE $1 OR lower(city) = lower($2) OR ${SOUNDS("$3")} OR EXISTS (SELECT 1 FROM unnest(specialisms) s WHERE s ILIKE $1) ORDER BY quality_score DESC, id LIMIT 20`, [like(q), cityOf(q), q])
      ).rows.map(galleryCard);
      const shows = await showsWhere(tx, `s.title ILIKE $1 OR s.curator ILIKE $1 OR s.${SOUNDS("$2")}`, [like(q), q], 20);
      // Posts behind a label are left out: a list of words has no cover to open.
      const posts = (
        await tx.query(
          `SELECT p.id, p.gallery_name AS gallery, CASE WHEN length(p.body) > 160 THEN left(p.body, 157) || '…' ELSE p.body END AS text, p.publish_at AS at FROM listed_posts p
            WHERE p.publish_at <= now() AND NOT p.restricted AND NOT p.ai_labelled AND p.label IS NULL AND p.body <> ''
              AND (p.body ILIKE $1 OR EXISTS (SELECT 1 FROM listed_post_works w WHERE w.post_id = p.id AND (w.title ILIKE $1 OR w.artist_name ILIKE $1))) ORDER BY p.publish_at DESC, p.id LIMIT 20`,
          [like(q)],
        )
      ).rows;
      const nothing = !posts.length && !shows.length && !works.length && !artists.length && !galleries.length;
      return { works: works.slice(0, 8).map(card), more_works: works.length > 8, artists, galleries, shows, posts, ...(nothing ? { close: await this.close(tx, q), broader: await this.broader(tx, q) } : { close: [], broader: [] }) };
    });
  }

  private async close(tx: Tx, q: string) {
    return blocked(q) ? [] : (await tx.query("SELECT kind, name, slug FROM public_suggest($1)", [q])).rows;
  }

  /** DSC-019: the words of a search that find works by themselves. */
  private async broader(tx: Tx, q: string) {
    const words = [...new Set(q.split(/\s+/).filter((w) => w.length > 2))].slice(0, 6);
    if (words.length < 2) return [];
    const out: { q: string; n: number }[] = [];
    for (const word of words) {
      const { sql, params } = where({ ...ANY, q: word, sort: "recommended" });
      const n = (await tx.query(`SELECT count(*)::int AS n FROM listed_works WHERE ${sql}`, params)).rows[0].n as number;
      if (n) out.push({ q: word, n });
    }
    return out;
  }

  suggest(q: string) {
    return this.db.tx({}, async (tx) => this.close(tx, q));
  }
}
