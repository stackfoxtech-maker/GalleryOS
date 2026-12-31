import { Injectable } from "@nestjs/common";
import { Problem } from "../common/problem.js";
import { Db, type Tx } from "../db/db.service.js";
import { showsWhere } from "../exhibitions/public-shows.service.js";
import { profileLinks } from "../linkhub/links.service.js";
import { CARD, card, picture } from "./cards.js";
import { openStatus, type Opening } from "./hours.js";
import type { Pin } from "./pin.js";

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const PAGE = 24;

/** The columns of a profile that its public page shows. listed_galleries and gallery_profiles share them. */
export const PROFILE = `slug, name, city, state, verification_level, about, phone, email, website, whatsapp, instagram, specialisms,
  by_appointment, places, highlights, cover_key, cover_alt, logo_key, languages`;

export interface Place extends Opening {
  id: string;
  name: string | null;
  address: string | null;
  city: string | null;
  access: string[];
  /** Not there on places saved before there was a map. */
  pin?: Pin | null;
}

/**
 * The gallery page's data. The preview in the console goes through here too, so it cannot differ from the page (S-MKT-04);
 * its works come from the gallery's own tables, because a draft profile has none in listed_works yet.
 */
export async function galleryPage(tx: Tx, tenantId: string | null, p: Record<string, any>, works = "listed_works") {
  const highlights = p.highlights.length
    ? (await tx.query(`SELECT ${CARD} FROM ${works} WHERE tenant_id = $1 AND id = ANY($2) ORDER BY array_position($2, id)`, [tenantId, p.highlights])).rows
    : [];
  const latest = highlights.length ? [] : (await tx.query(`SELECT ${CARD} FROM ${works} WHERE tenant_id = $1 ORDER BY published_at DESC, id LIMIT 4`, [tenantId])).rows;
  return {
    slug: p.slug,
    name: p.name,
    city: p.city,
    claimed: p.state !== "unclaimed",
    verified: p.verification_level >= 2,
    about: p.about,
    phone: p.phone,
    email: p.email,
    website: p.website,
    whatsapp: p.whatsapp,
    instagram: p.instagram,
    specialisms: p.specialisms,
    languages: p.languages,
    by_appointment: p.by_appointment,
    cover: { large: picture(p.cover_key, "large"), alt: p.cover_alt },
    logo: picture(p.logo_key, "thumb"),
    // A new place whose address waits for review is not shown yet.
    places: (p.places as Place[]).filter((l) => l.address).map(({ id: _, ...l }) => ({ ...l, status: p.by_appointment ? null : openStatus(l) })),
    highlights: highlights.map(card),
    latest: latest.map(card),
  };
}

/** S-PUB-05 and S-PUB-07: what visitors read, from the listed_* views only. */
@Injectable()
export class PublicService {
  constructor(private readonly db: Db) {}

  private async gallery(tx: Tx, slug: string) {
    const row = (await tx.query(`SELECT tenant_id, ${PROFILE} FROM listed_galleries WHERE slug = $1`, [slug])).rows[0];
    if (!row) throw NOT_FOUND;
    return row;
  }

  galleryPage(slug: string) {
    return this.db.tx({}, async (tx) => {
      const { tenant_id, ...profile } = await this.gallery(tx, slug);
      return galleryPage(tx, tenant_id, profile);
    });
  }

  /** Newest first, a page at a time. */
  galleryWorks(slug: string, page: number) {
    return this.db.tx({}, async (tx) => {
      const { tenant_id } = await this.gallery(tx, slug);
      const { rows } = await tx.query(`SELECT ${CARD} FROM listed_works WHERE tenant_id = $1 ORDER BY published_at DESC, id LIMIT $2 OFFSET $3`, [tenant_id, PAGE + 1, (page - 1) * PAGE]);
      return { works: rows.slice(0, PAGE).map(card), more: rows.length > PAGE };
    });
  }

  galleryArtists(slug: string) {
    return this.db.tx({}, async (tx) => {
      const { tenant_id } = await this.gallery(tx, slug);
      return (await tx.query("SELECT slug, name, birth_year, works FROM listed_artists WHERE tenant_id = $1 ORDER BY lower(name), slug LIMIT 500", [tenant_id])).rows;
    });
  }

  /** One page for an artist across every gallery that shows them. Each work names its gallery; each biography, whose it is. */
  artistPage(slug: string, page: number) {
    return this.db.tx({}, async (tx) => {
      const records = (await tx.query("SELECT name, birth_year, death_year, city, bio, website, instagram, represented, portrait_key, portrait_alt, portrait_credit, gallery_slug, gallery_name, gallery_city, works FROM listed_artists WHERE slug = $1 ORDER BY created_at, artist_id", [slug])).rows;
      if (!records[0]) throw NOT_FOUND;
      const { rows } = await tx.query(`SELECT ${CARD} FROM listed_works WHERE artist_slug = $1 ORDER BY published_at DESC, id LIMIT $2 OFFSET $3`, [slug, PAGE + 1, (page - 1) * PAGE]);
      const bio = records.find((r) => r.bio);
      const portrait = records.find((r) => r.portrait_key);
      // Each fact from the first gallery that gives it.
      const first = (key: string) => records.find((r) => r[key])?.[key] ?? null;
      const entries = (await tx.query("SELECT kind, year, title, place, url FROM listed_artist_entries WHERE slug = $1 ORDER BY kind, year DESC NULLS LAST, lower(title) LIMIT 500", [slug])).rows;
      return {
        slug,
        name: records[0].name,
        birth_year: first("birth_year"),
        death_year: first("death_year"),
        city: first("city"),
        website: first("website"),
        instagram: first("instagram"),
        portrait: portrait ? { image: picture(portrait.portrait_key, "large"), alt: portrait.portrait_alt, credit: portrait.portrait_credit } : null,
        entries,
        links: await profileLinks(tx, "artist", slug),
        /** None: visitors can ask to hear when there is one. */
        available: (await tx.query("SELECT count(*)::int AS n FROM listed_works WHERE artist_slug = $1 AND status = 'available'", [slug])).rows[0].n as number,
        bio: bio ? { text: bio.bio, gallery: bio.gallery_name } : null,
        galleries: records.map((r) => ({ slug: r.gallery_slug, name: r.gallery_name, city: r.gallery_city, works: r.works, represented: r.represented })),
        shows: await showsWhere(tx, "EXISTS (SELECT 1 FROM listed_show_works w WHERE w.show_id = s.id AND w.artist_slug = $1)", [slug], 50),
        works: rows.slice(0, PAGE).map(card),
        more: rows.length > PAGE,
      };
    });
  }
}
