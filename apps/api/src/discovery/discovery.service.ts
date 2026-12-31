import { Injectable } from "@nestjs/common";
import { slugify } from "../account/slug.js";
import { Problem } from "../common/problem.js";
import { Db, type Tx } from "../db/db.service.js";
import { showsWhere } from "../exhibitions/public-shows.service.js";
import { CARD, card, picture } from "../presence/cards.js";
import { openStatus } from "../presence/hours.js";
import type { Place } from "../presence/public.service.js";
import { rail } from "./rails.js";
import { categoryOf, cityOf } from "./words.js";

const PAGE = 24;
const ANY = { q: null, category: null, price: null, size: null, orientation: null, city: null, artist: null, gallery: null, available: false, verified: false, page: 1 };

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
  price: keyof typeof PRICE_BANDS | "on-request" | null;
  size: keyof typeof SIZES | null;
  orientation: (typeof ORIENTATIONS)[number] | null;
  city: string | null;
  /** The address of one artist or gallery. */
  artist: string | null;
  gallery: string | null;
  available: boolean;
  verified: boolean;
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
  sort: (typeof GALLERY_SORTS)[number];
  page: number;
}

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

/** The conditions of a filter, leaving out `except` for counting that filter's own choices. */
function where(f: WorkFilter, except?: "category" | "price" | "city") {
  const params: unknown[] = [];
  const p = (value: unknown) => `$${params.push(value)}`;
  const parts = ["true"];
  if (f.q) {
    const category = categoryOf(f.q);
    const q = p(like(f.q));
    parts.push(`(title ILIKE ${q} OR artist_name ILIKE ${q} OR medium ILIKE ${q} OR gallery_name ILIKE ${q}${category ? ` OR category = ${p(category)}` : ""})`);
  }
  if (f.category && except !== "category") parts.push(`category = ${p(f.category)}`);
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
      return { works: rows.map(card), total, more: total > f.page * PAGE, facets: await this.facets(tx, f) };
    });
  }

  /** How many works each choice would leave. */
  private async facets(tx: Tx, f: WorkFilter) {
    const count = async (except: "category" | "price" | "city", value: string) => {
      const { sql, params } = where(f, except);
      return (await tx.query(`SELECT ${value} AS value, count(*)::int AS n FROM listed_works WHERE ${sql} GROUP BY 1 HAVING ${value} IS NOT NULL ORDER BY 2 DESC, 1 LIMIT 50`, params)).rows as { value: string; n: number }[];
    };
    const band = Object.entries(PRICE_BANDS).map(([key, [from, to]]) => `WHEN currency = 'INR' AND price_minor >= ${from}${to === null ? "" : ` AND price_minor < ${to}`} THEN '${key}'`).join(" ");
    return {
      category: await count("category", "category"),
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
        WHERE ($1::text IS NULL OR name ILIKE $1 OR EXISTS (SELECT 1 FROM unnest(specialisms) s WHERE s ILIKE $1)) AND ($2::text IS NULL OR lower(city) = lower($2))
          AND ($3::text IS NULL OR $3 = ANY (specialisms)) AND (NOT $4 OR verification_level >= 2)
          AND (NOT $5 OR EXISTS (SELECT 1 FROM jsonb_array_elements(places) l WHERE l->'access' ? 'step_free'))
        ORDER BY ${f.sort === "name" ? "lower(name)" : "quality_score DESC, lower(name)"}, id LIMIT 2000`,
      [f.q && like(f.q), f.city && cityOf(f.city), f.specialism, f.verified, f.step_free],
    );
    // "Open now" depends on each place's own clock and holidays, so it is decided here.
    // shortcut: every match is read for each page; store the next change of state when a city passes 2,000 galleries.
    const all = rows.map(galleryCard).filter((g) => !f.open || g.status?.open);
    return { galleries: all.slice((f.page - 1) * PAGE, f.page * PAGE), total: all.length, more: all.length > f.page * PAGE, ...(await this.places(tx)) };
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
      const found = city && specialism !== undefined ? await this.findGalleries(tx, { q: null, city, specialism, verified: false, open: false, step_free: false, sort: "recommended", page }) : null;
      if (!found || found.total < 3) throw new Problem(404, "not_found", "Not found");
      return { city, specialism, ...found };
    });
  }

  /** §9.2: the home page as an ordered list of modules; one below its minimum is left out. */
  home(city: string | null) {
    return this.db.tx({}, async (tx) => {
      const modules: { type: string; id: string; title: string; reason: string | null; items: unknown[] }[] = [];
      const taken = new Set<string>();
      const works = async (condition: string, order: string) => (await tx.query(`SELECT ${CARD} FROM listed_works WHERE status = 'available' AND image_key IS NOT NULL AND ${condition} ORDER BY ${order} LIMIT 200`)).rows as any[];
      const add = (id: string, title: string, reason: string | null, items: any[] | null) => items && modules.push({ type: "works", id, title, reason, items: items.map(card) });

      const categories = (await tx.query("SELECT category AS value, count(*)::int AS n FROM listed_works WHERE category <> 'other' GROUP BY 1 ORDER BY 2 DESC, 1")).rows;
      if (categories.length) modules.push({ type: "categories", id: "H2", title: "Browse by medium", reason: null, items: categories });

      add("H4", "New this week", null, rail(await works("published_at > now() - interval '7 days'", "published_at DESC, id"), taken));

      const near = city ? cityOf(city).toLowerCase() : null;
      const shows = await showsWhere(tx, "s.state = 'open' OR (s.state = 'upcoming' AND s.starts_on <= s.today + 30)", [], 200);
      const local = shows.filter((s) => near && s.city?.toLowerCase() === near);
      if (shows.length >= 4) modules.push({ type: "shows", id: "H5", title: "Featured shows", reason: local.length ? `Starting with ${city}` : null, items: [...new Set([...local, ...shows])].slice(0, 12) });

      const galleries = (
        await tx.query(`SELECT ${GALLERY} FROM listed_galleries g WHERE verification_level >= 2 ORDER BY (lower(city) = $1) DESC NULLS LAST, quality_score DESC, id LIMIT 12`, [near])
      ).rows.map(galleryCard);
      if (galleries.length >= 4) modules.push({ type: "galleries", id: "H6", title: "Galleries to know", reason: near ? `Starting with ${city}` : null, items: galleries });

      add("H7", "Trending now", "Most saved and asked about in the last two weeks", rail(await works("heat > 0", "heat DESC, published_at DESC, id"), taken));

      const { price } = await this.facets(tx, { ...ANY, available: true, sort: "newest" });
      const bands = Object.keys(PRICE_BANDS).flatMap((key) => price.filter((b) => b.value === key));
      if (bands.length) modules.push({ type: "prices", id: "H11", title: "Shop by price", reason: null, items: bands });
      return { modules, cities: (await this.places(tx)).cities };
    });
  }

  /** S-PUB-13: works, artists, galleries and shows for one query, with close names when there is nothing. */
  search(q: string) {
    return this.db.tx({}, async (tx) => {
      const { sql, params } = where({ ...ANY, q, sort: "recommended" });
      const works = (await tx.query(`SELECT ${CARD} FROM listed_works WHERE ${sql} ORDER BY ${ORDER.recommended} LIMIT 9`, params)).rows;
      const artists = (await tx.query("SELECT slug, min(name) AS name, sum(works)::int AS works, string_agg(DISTINCT gallery_name, ', ') AS galleries FROM listed_artists WHERE name ILIKE $1 GROUP BY slug ORDER BY 3 DESC, 2 LIMIT 20", [like(q)])).rows;
      const galleries = (
        await tx.query(`SELECT ${GALLERY} FROM listed_galleries g WHERE name ILIKE $1 OR lower(city) = lower($2) OR EXISTS (SELECT 1 FROM unnest(specialisms) s WHERE s ILIKE $1) ORDER BY quality_score DESC, id LIMIT 20`, [like(q), cityOf(q)])
      ).rows.map(galleryCard);
      const shows = await showsWhere(tx, "s.title ILIKE $1 OR s.curator ILIKE $1", [like(q)], 20);
      const nothing = !shows.length && !works.length && !artists.length && !galleries.length;
      return { works: works.slice(0, 8).map(card), more_works: works.length > 8, artists, galleries, shows, close: nothing ? (await tx.query("SELECT kind, name, slug FROM public_suggest($1)", [q])).rows : [] };
    });
  }

  suggest(q: string) {
    return this.db.tx({}, async (tx) => (await tx.query("SELECT kind, name, slug FROM public_suggest($1)", [q])).rows);
  }
}
