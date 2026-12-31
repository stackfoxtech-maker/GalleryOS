import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { slugify, withSuffix } from "../account/slug.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { uploadForm, verifyUpload } from "../inventory/cloudinary.js";
import { picture } from "./cards.js";
import type { Pin } from "./pin.js";
import { galleryPage, type Place } from "./public.service.js";

export const ACCESS = ["step_free", "lift", "accessible_toilet", "seating", "parking", "large_print"] as const;

export interface ProfileInput {
  name: string;
  city: string | null;
  about: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  whatsapp: string | null;
  instagram: string | null;
  /** Other spellings and names people search for. */
  also_known: string | null;
  specialisms: string[];
  by_appointment: boolean;
  places: (Omit<Place, "id"> & { id: string | null })[];
  highlights: string[];
  cover_alt: string | null;
}

/** §11.1 sensitive edits: once a profile is public, these wait for review and everything else is live at once. */
interface Pending {
  name?: string;
  city?: string | null;
  places?: Record<string, { address: string | null; city: string | null; pin?: Pin | null }>;
}

const EDIT = `id, slug, name, city, state, verification_level, about, phone, email, website, whatsapp, instagram, also_known, specialisms, by_appointment,
  places, highlights, cover_key, cover_alt, logo_key, pending, submitted_at, review_note, version`;

/** The profile as it will be once what waits for review is accepted: what the editor and the preview show. */
export function withPending<T extends { name: string; city: string | null; places: Place[]; pending: Pending | null }>(p: T): T {
  if (!p.pending) return p;
  const { places = {}, ...rest } = p.pending;
  return { ...p, ...rest, places: p.places.map((l) => ({ ...l, ...places[l.id] })) };
}

/** Splits an edit to a public profile into what is stored now and what waits. A new place waits with its address, and a pin with the address it belongs to. */
export function splitSensitive(live: { name: string; city: string | null; places: Place[] }, next: { name: string; city: string | null; places: Place[] }) {
  const pending: Pending = {};
  if (next.name !== live.name) pending.name = next.name;
  if (next.city !== live.city) pending.city = next.city;
  const waiting: NonNullable<Pending["places"]> = {};
  const places = next.places.map((l) => {
    const was = live.places.find((o) => o.id === l.id);
    if (was && was.address === l.address && was.city === l.city) return l;
    if (!was && !l.address) return l;
    waiting[l.id] = { address: l.address, city: l.city, pin: l.pin ?? null };
    return { ...l, address: was?.address ?? null, city: was?.city ?? null, pin: was?.pin ?? null };
  });
  if (Object.keys(waiting).length) pending.places = waiting;
  return { name: live.name, city: live.city, places, pending: Object.keys(pending).length ? pending : null };
}

/** listed_works for one's own gallery, whatever the state of its profile. */
const OWN_WORKS = `(SELECT a.id, a.tenant_id, a.slug, a.title, a.year_made, a.medium, a.status, a.published_at, a.currency,
    CASE WHEN a.price_visibility = 'public' AND a.status = 'available' THEN a.retail_price_minor END AS price_minor,
    r.name AS artist_name, i.slug AS artist_slug, p.name AS gallery_name, p.slug AS gallery_slug, p.city, p.verification_level, m.storage_key AS image_key, m.alt_text AS image_alt
  FROM artworks a JOIN gallery_profiles p ON p.tenant_id = a.tenant_id JOIN artists r ON r.id = a.artist_id JOIN artist_identities i ON i.id = r.identity_id
  LEFT JOIN LATERAL (SELECT storage_key, alt_text FROM media WHERE subject_type = 'artwork' AND subject_id = a.id AND kind = 'image' AND media_open(media) ORDER BY sort_order, id LIMIT 1) m ON true
  WHERE a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')) w`;

/** S-MKT-04 the gallery edits what the public sees, sends it for review, and previews the page. */
@Injectable()
export class ProfileService {
  constructor(private readonly db: Db) {}

  get(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      const { cover_key, logo_key, ...profile } = withPending(await this.own(tx, false));
      const works = (await tx.query("SELECT id, title FROM artworks WHERE published_at IS NOT NULL AND status NOT IN ('draft','archived','returned') ORDER BY published_at DESC LIMIT 200")).rows;
      const quality = (await tx.query("SELECT gallery_quality(app_tenant()) AS q")).rows[0].q;
      return { ...profile, cover: picture(cover_key, "thumb"), logo: picture(logo_key, "thumb"), works, quality, missing: this.missing(profile) };
    });
  }

  preview(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      const { languages } = (await tx.query("SELECT languages FROM tenants WHERE id = app_tenant()")).rows[0];
      return galleryPage(tx, actor.tenantId!, { ...withPending(await this.own(tx, false)), languages }, OWN_WORKS);
    });
  }

  save(actor: Actor, version: number, input: ProfileInput) {
    return this.db.tx(actor, async (tx) => {
      const profile = await this.own(tx);
      if (profile.state === "suspended") throw new Problem(409, "suspended", "This profile is suspended", "Contact Gallery OS before changing it");
      const known = new Set(withPending(profile).places.map((l: Place) => l.id));
      const places: Place[] = input.places.map((l) => ({ ...l, id: l.id && known.has(l.id) ? l.id : uuidv7() }));
      const works = await tx.query("SELECT 1 FROM artworks WHERE id = ANY($1) AND published_at IS NOT NULL", [input.highlights]);
      if (works.rowCount !== input.highlights.length) throw new Problem(400, "invalid_request", "The request is not valid", "Highlights must be published works of this gallery");
      const next = { name: input.name, city: input.city, places };
      const stored = profile.state === "published" ? splitSensitive(profile, next) : { ...next, pending: null };
      const waits = stored.pending !== null || profile.state === "pending_review";
      const { rowCount } = await tx.query(
        `UPDATE gallery_profiles SET name = $2, city = $3, places = $4, pending = $5, about = $6, phone = $7, email = $8, website = $9,
                whatsapp = $10, instagram = $11, specialisms = $12, by_appointment = $13, highlights = $14, cover_alt = $15, also_known = $17,
                submitted_at = CASE WHEN $16 THEN coalesce(submitted_at, now()) END, version = version + 1, updated_at = now()
          WHERE tenant_id = app_tenant() AND version = $1`,
        [
          version, stored.name, stored.city, JSON.stringify(stored.places), stored.pending && JSON.stringify(stored.pending), input.about, input.phone, input.email,
          input.website, input.whatsapp, input.instagram, input.specialisms, input.by_appointment, input.highlights, input.cover_alt, waits, input.also_known,
        ],
      );
      if (!rowCount) throw new Problem(409, "stale_version", "Someone else changed the profile", "Reload to see their changes, then edit again");
      await audit(tx, "profile.update", "gallery_profile", profile.id, { ...input, waits: stored.pending });
      return { waits: stored.pending !== null };
    });
  }

  /** draft → pending_review, or back again; a published profile can be taken down to a draft. */
  move(actor: Actor, to: "pending_review" | "draft") {
    return this.db.tx(actor, async (tx) => {
      const profile = await this.own(tx);
      const from = to === "draft" ? ["pending_review", "published"] : ["draft"];
      if (!from.includes(profile.state)) throw new Problem(409, "wrong_state", "That is not possible for this profile now");
      if (to === "pending_review") {
        const missing = this.missing(profile);
        if (missing.length) throw new Problem(422, "not_ready", "The profile cannot be sent yet", `Add ${missing.join(", ")}`);
      }
      // Taking a profile down keeps what was waiting: it is all a draft now.
      const now = withPending(profile);
      await tx.query(
        `UPDATE gallery_profiles SET state = $1, name = $2, city = $3, places = $4, pending = NULL, version = version + 1, updated_at = now(),
                submitted_at = CASE WHEN $1 = 'pending_review' THEN now() END, review_note = CASE WHEN $1 = 'pending_review' THEN NULL ELSE review_note END
          WHERE tenant_id = app_tenant()`,
        [to, now.name, now.city, JSON.stringify(now.places)],
      );
      await audit(tx, to === "draft" ? "profile.withdraw" : "profile.submit", "gallery_profile", profile.id, { from: profile.state });
      return { state: to };
    });
  }

  // --- cover and logo: like artwork images, the browser uploads to Cloudinary between these two calls -------

  presign(actor: Actor) {
    const account = this.cloudinary();
    return this.db.tx(actor, async (tx) => uploadForm(account, `${actor.tenantId}/${(await this.own(tx)).id}/${uuidv7()}`));
  }

  setPicture(actor: Actor, kind: "cover" | "logo", upload: { public_id: string; version: string; signature: string } | null) {
    return this.db.tx(actor, async (tx) => {
      const { id } = await this.own(tx);
      if (upload && !(upload.public_id.startsWith(`${actor.tenantId}/${id}/`) && verifyUpload(this.cloudinary(), upload.public_id, upload.version, upload.signature))) {
        throw new Problem(400, "invalid_upload", "This upload could not be confirmed", "Upload the image again");
      }
      await tx.query(`UPDATE gallery_profiles SET ${kind}_key = $1, updated_at = now() WHERE tenant_id = app_tenant()`, [upload?.public_id ?? null]);
      await audit(tx, `profile.${kind}`, "gallery_profile", id, { storage_key: upload?.public_id ?? null });
      return { id };
    });
  }

  private cloudinary() {
    if (!config.cloudinary) throw new Problem(503, "uploads_unavailable", "Image uploads are not set up", "Set CLOUDINARY_URL on the API");
    return config.cloudinary;
  }

  /** What a listing must have before anyone reviews it. */
  private missing(p: { about: string | null; city: string | null; places: Place[]; phone: string | null; email: string | null }): string[] {
    return [!p.about && "a text about the gallery", !p.city && "the city", !p.places.some((l) => l.address) && "an address", !p.phone && !p.email && "a phone number or email"].filter((m): m is string => Boolean(m));
  }

  /** The gallery's own profile; the first visit starts a draft from what the gallery already entered. */
  private async own(tx: Tx, lock = true) {
    await requirePermission(tx, "presence.profile.write");
    const read = async () => (await tx.query(`SELECT ${EDIT} FROM gallery_profiles WHERE tenant_id = app_tenant()${lock ? " FOR UPDATE" : ""}`)).rows[0];
    const found = await read();
    if (found) return found;
    const tenant = (await tx.query("SELECT name, slug FROM tenants WHERE id = app_tenant()")).rows[0];
    const locations = (await tx.query("SELECT name, address FROM locations WHERE kind = 'gallery' ORDER BY name, id LIMIT 10")).rows;
    const places: Place[] = locations.map((l) => ({ id: uuidv7(), name: l.name, address: l.address, city: null, timezone: "Asia/Kolkata", hours: {}, closed: [], access: [] }));
    for (let slug = tenant.slug, attempt = 0; ; slug = withSuffix(slugify(tenant.name)), attempt++) {
      const { rowCount } = await tx.query("INSERT INTO gallery_profiles (id, tenant_id, slug, name) VALUES ($1, app_tenant(), $2, $3) ON CONFLICT DO NOTHING", [uuidv7(), slug, tenant.name]);
      if (rowCount || (await read())) break;
      if (attempt === 4) throw new Error(`no free address for ${tenant.slug}`);
    }
    await tx.query("UPDATE gallery_profiles SET places = $1 WHERE tenant_id = app_tenant() AND version = 1", [JSON.stringify(places)]);
    return read();
  }
}
