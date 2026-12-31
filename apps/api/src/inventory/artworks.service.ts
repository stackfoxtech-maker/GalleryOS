import { Injectable } from "@nestjs/common";
import { hasPermission, requirePermission } from "../access/access.js";
import { slugify, withSuffix } from "../account/slug.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { attempt } from "../db/attempt.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { LIVE, SOLD, syncAvailability } from "../sales/availability.js";
import { editPost } from "../posts/edit.js";
import { publicLinks } from "../linkhub/links.service.js";
import { imageUrl, SIZES, uploadForm, verifyUpload } from "./cloudinary.js";
import { mayChangeWork, mayWriteStatus } from "./drafts.js";

export const CATEGORIES = ["painting", "drawing", "sculpture", "print", "photograph", "textile", "ceramic", "digital", "other"] as const;
export const STYLES = ["abstract", "figurative", "realist", "impressionist", "expressionist", "surrealist", "minimalist", "conceptual", "pop", "neo_tantra", "miniature", "folk_tribal", "classical"] as const;
export const SUBJECTS = ["portrait", "people", "daily_life", "landscape", "city_buildings", "animals_plants", "still_life", "myth_faith", "history_politics"] as const;
/** What pictures belong to, and its table. */
const PICTURED = { artwork: "artworks", artist: "artists", show: "exhibitions", post: "posts" } as const;
export type Pictured = keyof typeof PICTURED;
// on_hold, returned and archived are set by holds, consignments and archiving, not typed in. An edit may keep on_hold.
export const STATUSES = ["draft", "available", "reserved", "sold", "not_for_sale", "on_loan"] as const;
export const OWNERSHIPS = ["owned", "consigned", "loan_in"] as const;
export const PRICE_VISIBILITIES = ["public", "on_request", "hidden"] as const;
export const EXPORT_RESTRICTIONS = ["none", "antiquity", "art_treasure"] as const;
export const AI_DECLARATIONS = ["none", "assisted", "generated"] as const;

export interface ArtworkInput {
  artist_id: string;
  inventory_no: string | null; // null: the next number
  title: string;
  year_made: number | null;
  medium: string | null;
  about: string | null;
  category: (typeof CATEGORIES)[number];
  style: (typeof STYLES)[number] | null;
  subject: (typeof SUBJECTS)[number] | null;
  height_mm: number | null;
  width_mm: number | null;
  depth_mm: number | null;
  framed_height_mm: number | null;
  framed_width_mm: number | null;
  framed_depth_mm: number | null;
  provenance: string | null;
  exhibition_history: string | null;
  history_public: boolean;
  edition_size: number;
  status: (typeof STATUSES)[number] | "on_hold";
  ownership: (typeof OWNERSHIPS)[number];
  retail_price_minor: number | null | undefined; // undefined: keep what is stored
  cost_price_minor: number | null | undefined;
  price_visibility: (typeof PRICE_VISIBILITIES)[number];
  ai_declaration: (typeof AI_DECLARATIONS)[number];
  is_resale: boolean | undefined; // undefined: keep what is stored
  export_restriction: (typeof EXPORT_RESTRICTIONS)[number] | undefined;
}

export interface NewImage {
  public_id: string;
  version: string;
  signature: string;
  width: number | null;
  height: number | null;
  sha256: string; // hex
  alt_text: string | null;
  credit: string | null;
}

export const IMAGE_ROLES = ["view", "detail", "back", "signature", "installation", "process", "condition"] as const;
export const IMAGE_RIGHTS = ["owned", "licensed", "artist_permission", "unknown"] as const;

/** What is said about a picture. The last four are only for pictures of works; left out, they stay as they are. */
export interface ImageFacts {
  alt_text: string | null;
  credit: string | null;
  role?: (typeof IMAGE_ROLES)[number];
  visibility?: "public" | "private";
  rights_status?: (typeof IMAGE_RIGHTS)[number];
  rights_expires_on?: string | null;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
/** For people, in the note about an edit that came too late. */
const FIELD_NAMES: Record<string, string> = {
  artist_id: "the artist", inventory_no: "the inventory number", title: "the title", year_made: "the year", medium: "the medium", about: "the story", category: "the category", style: "the style", subject: "the subject", height_mm: "the height",
  width_mm: "the width", depth_mm: "the depth", edition_size: "the edition size", status: "the availability", ownership: "the ownership", cost_price_minor: "the cost", price_visibility: "who sees the price",
  ai_declaration: "the use of AI", is_resale: "whether it is a resale", export_restriction: "the export rule", framed_height_mm: "the framed height", framed_width_mm: "the framed width",
  framed_depth_mm: "the framed depth", provenance: "the provenance", exhibition_history: "the exhibition history", history_public: "whether its past is public", price: "the price",
};
const ON_HOLD_IS_SET = new Problem(400, "invalid_request", "The request is not valid", "status on_hold is set by placing a hold");
const COLUMNS = `a.id, a.artist_id, r.name AS artist, a.inventory_no, a.slug, a.title, a.year_made, a.medium, a.about,
  a.category, a.style, a.subject, a.height_mm, a.width_mm, a.depth_mm, a.edition_size, a.status, a.ownership, a.retail_price_minor,
  a.cost_price_minor, a.currency, a.price_visibility, a.ai_declaration, a.is_resale, a.export_restriction,
  a.framed_height_mm, a.framed_width_mm, a.framed_depth_mm, a.provenance, a.exhibition_history, a.history_public, a.published_at, a.version, a.updated_at`;

function cloudinary() {
  if (!config.cloudinary) throw new Problem(503, "uploads_unavailable", "Image uploads are not set up", "Set CLOUDINARY_URL on the API");
  return config.cloudinary;
}

const url = (key: string, size: keyof typeof SIZES) => (config.cloudinary ? imageUrl(config.cloudinary, key, size) : null);

const PAGE = 50;
export const WORK_SORTS = {
  newest: "a.id DESC",
  updated: "a.updated_at DESC",
  title: "lower(a.title)",
  artist: "lower(r.name), lower(a.title)",
  number: "a.inventory_no",
  "price-up": "a.retail_price_minor NULLS LAST",
  "price-down": "a.retail_price_minor DESC NULLS LAST",
} as const;

export interface WorkQuery {
  q: string | null;
  status: string | null;
  /** One of the gallery's places, or "out": with someone else. */
  place: string | null;
  category: string | null;
  ownership: string | null;
  public: boolean | null;
  /** Only these, for a page about ticked works. */
  ids: string[] | null;
  sort: keyof typeof WORK_SORTS;
  page: number;
}

export interface BulkChange {
  status: ArtworkInput["status"] | null;
  price_visibility: ArtworkInput["price_visibility"] | null;
  price: { set: number } | { percent: number } | null;
  published: boolean | null;
  archive: boolean;
}

interface BulkResult {
  id: string;
  title: string;
  inventory_no: string;
  currency: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  error: string | null;
}

/** What an edit may change; the price is told on its own. */
const EDITED = `artist_id, inventory_no, title, year_made, medium, about, category, style, subject, height_mm, width_mm, depth_mm, edition_size, status, ownership, cost_price_minor, price_visibility,
  ai_declaration, is_resale, export_restriction, framed_height_mm, framed_width_mm, framed_depth_mm, provenance, exhibition_history, history_public`;

/** Thrown to roll a dry run back. */
class DryRun extends Error {}

/** Who may see what: prices need inventory.price.read and cost needs inventory.cost.read (S-INV-01). */
async function visibility(tx: Tx) {
  const price = await hasPermission(tx, "inventory.price.read");
  const cost = await hasPermission(tx, "inventory.cost.read");
  return <T extends { retail_price_minor?: unknown; cost_price_minor?: unknown }>(row: T): T => {
    const out = { ...row };
    if (!price) delete out.retail_price_minor;
    if (!cost) delete out.cost_price_minor;
    return out;
  };
}

/** S-INV-03 "publish needs title, artist, image, size, medium, availability and price or on request". */
function missingToPublish(work: Record<string, unknown>, images: number): string[] {
  return [
    !images && "an image visitors may see",
    !(work.height_mm && work.width_mm) && "height and width",
    !work.medium && "the medium",
    work.status === "draft" && "availability",
    work.price_visibility === "public" && work.retail_price_minor == null && "a price, or set the price to on request",
  ].filter((m): m is string => Boolean(m));
}

/** S-INV-01 to 04: the works of a gallery and their images. */
@Injectable()
export class ArtworksService {
  constructor(private readonly db: Db) {}

  /** A page of works, how many there are in all, and how many of each availability the other filters leave. */
  list(actor: Actor, f: WorkQuery) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const show = await visibility(tx);
      // The order would tell the prices.
      const sort = f.sort.startsWith("price") && !(await hasPermission(tx, "inventory.price.read")) ? "newest" : f.sort;
      const from = `artworks a JOIN artists r ON r.id = a.artist_id
          WHERE ($1::text IS NULL OR a.title ILIKE '%' || $1 || '%' OR r.name ILIKE '%' || $1 || '%' OR a.inventory_no ILIKE $1 || '%')
            AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM current_locations p JOIN editions e ON e.id = p.edition_id
                                              WHERE e.artwork_id = a.id AND CASE $2 WHEN 'out' THEN NOT p.here ELSE p.location_id::text = $2 END))
            AND ($3::text IS NULL OR a.category = $3) AND ($4::text IS NULL OR a.ownership = $4) AND ($5::boolean IS NULL OR (a.published_at IS NOT NULL) = $5)
            AND ($6::uuid[] IS NULL OR a.id = ANY ($6))`;
      const params = [f.q, f.place, f.category, f.ownership, f.public, f.ids];
      const { rows: counts } = await tx.query<{ status: string; n: number }>(`SELECT a.status, count(*)::int AS n FROM ${from} GROUP BY 1`, params);
      const total = counts.filter((c) => (f.status ? c.status === f.status : c.status !== "archived")).reduce((sum, c) => sum + c.n, 0);
      const { rows } = await tx.query(
        `WITH hit AS (SELECT a.id, row_number() OVER (ORDER BY ${WORK_SORTS[sort]}, a.id DESC) AS n FROM ${from}
                         AND CASE WHEN $7::text IS NULL THEN a.status <> 'archived' ELSE a.status = $7 END
                       ORDER BY n LIMIT ${PAGE} OFFSET $8)
         SELECT a.id, a.inventory_no, a.title, r.name AS artist, a.year_made, a.status, a.published_at, a.category, a.medium, a.height_mm, a.width_mm, a.depth_mm, a.edition_size, a.ownership,
                a.retail_price_minor, a.cost_price_minor, a.currency, a.updated_at,
                (SELECT m.storage_key FROM media m WHERE m.subject_type = 'artwork' AND m.subject_id = a.id AND m.kind = 'image' ORDER BY m.sort_order, m.id LIMIT 1) AS image,
                (SELECT coalesce(json_agg(p ORDER BY p.here DESC, p.name), '[]') FROM (SELECT p.name, p.here, count(*)::int AS copies FROM current_locations p JOIN editions e ON e.id = p.edition_id
                   WHERE e.artwork_id = a.id GROUP BY 1, 2) p) AS places
           FROM hit JOIN artworks a ON a.id = hit.id JOIN artists r ON r.id = a.artist_id ORDER BY hit.n`,
        [...params, f.status, (f.page - 1) * PAGE],
      );
      return { works: rows.map(({ image, ...row }) => show({ ...row, thumb: image && url(image, "thumb") })), total, more: total > f.page * PAGE, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const work = (await tx.query(`SELECT ${COLUMNS} FROM artworks a JOIN artists r ON r.id = a.artist_id WHERE a.id = $1`, [id])).rows[0];
      if (!work) throw NOT_FOUND;
      const images = (
        await tx.query(
          `SELECT id, storage_key, encode(sha256, 'hex') AS sha256, width_px, height_px, alt_text, credit, role, visibility, rights_status, rights_expires_on::text AS rights_expires_on, media_open(media) AS open FROM media
            WHERE subject_type = 'artwork' AND subject_id = $1 AND kind = 'image' ORDER BY sort_order, id`,
          [id],
        )
      ).rows.map(({ storage_key, ...m }) => ({ ...m, thumb: url(storage_key, "thumb"), large: url(storage_key, "large") }));
      const show = await visibility(tx);
      // S-INV-02 "consigned: owner and agreement shown", to those who may see agreements.
      const agreement =
        work.ownership === "consigned" && (await hasPermission(tx, "consignment.agreement.read"))
          ? ((await tx.query("SELECT id, reference, party_name, ends_on::text AS ends_on FROM consignments WHERE id = active_agreement($1)", [id])).rows[0] ?? null)
          : undefined;
      // INV-004: every place with how many copies are there; copies nobody placed yet are left out.
      const places = (
        await tx.query("SELECT p.name, p.here, count(*)::int AS copies FROM current_locations p JOIN editions e ON e.id = p.edition_id WHERE e.artwork_id = $1 GROUP BY p.name, p.here ORDER BY p.here DESC, p.name LIMIT 20", [id])
      ).rows;
      return { ...show(work), images, places, missing_to_publish: missingToPublish(work, images.filter((m) => m.open).length), agreement };
    });
  }

  /** A phone without a signal sends its works later and maybe twice, so it may choose the id: the second time finds the work of the first. */
  create(actor: Actor, input: ArtworkInput, id = uuidv7()) {
    return this.db.tx(actor, async (tx) => {
      await mayWriteStatus(tx, input.status);
      if ((await tx.query("SELECT 1 FROM artworks WHERE id = $1", [id])).rowCount) return { id, existed: true };
      if (input.status === "on_hold") throw ON_HOLD_IS_SET;
      const canPrice = await hasPermission(tx, "inventory.price.write");
      const canCost = canPrice && (await hasPermission(tx, "inventory.cost.read"));
      const artist = (await tx.query<{ name: string }>("SELECT name FROM artists WHERE id = $1", [input.artist_id])).rows[0];
      if (!artist) throw new Problem(400, "invalid_request", "The request is not valid", "artist_id is not one of this gallery's artists");
      const currency = (await tx.query<{ currency: string }>("SELECT currency FROM tenants WHERE id = app_tenant()")).rows[0]!.currency;
      // One automatic number at a time per gallery, so people adding works together never get the same one.
      if (!input.inventory_no) await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('inventory_no' || app_tenant()::text, 0))");
      const inventoryNo =
        input.inventory_no ??
        `GOS-${String(
          (await tx.query<{ n: number }>("SELECT coalesce(max(substring(inventory_no FROM '^GOS-([0-9]{1,9})$')::int), 0) + 1 AS n FROM artworks")).rows[0]!.n,
        ).padStart(4, "0")}`;
      for (let attempt = 0; ; attempt++) {
        await tx.query("SAVEPOINT work");
        try {
          await tx.query(
            `INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, year_made, medium, about, category,
                                   height_mm, width_mm, depth_mm, edition_size, status, ownership, retail_price_minor,
                                   cost_price_minor, currency, price_visibility, ai_declaration, is_resale, export_restriction,
                                   framed_height_mm, framed_width_mm, framed_depth_mm, provenance, exhibition_history, history_public, style, subject)
             VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, coalesce($21, false), coalesce($22, 'none'), $23, $24, $25, $26, $27, $28, $29, $30)`,
            [
              id, input.artist_id, inventoryNo, withSuffix(slugify(`${artist.name} ${input.title}`)), input.title,
              input.year_made, input.medium, input.about, input.category, input.height_mm, input.width_mm,
              input.depth_mm, input.edition_size, input.status, input.ownership,
              canPrice ? (input.retail_price_minor ?? null) : null, canCost ? (input.cost_price_minor ?? null) : null, currency,
              input.price_visibility, input.ai_declaration, input.is_resale, input.export_restriction,
              input.framed_height_mm, input.framed_width_mm, input.framed_depth_mm, input.provenance, input.exhibition_history, input.history_public,
              input.style, input.subject,
            ],
          );
          break;
        } catch (e) {
          await tx.query("ROLLBACK TO SAVEPOINT work");
          const { code, constraint } = e as { code?: string; constraint?: string };
          if (code !== "23505" || attempt === 4) throw e;
          if (constraint === "artworks_tenant_id_inventory_no_key") {
            throw new Problem(409, "inventory_no_taken", "That inventory number is taken", `${inventoryNo} is already used`);
          }
          if (constraint === "artworks_pkey") throw new Problem(409, "id_taken", "This work is being saved already", "Try again");
        }
      }
      await audit(tx, "artwork.create", "artwork", id, input);
      return { id, existed: false };
    });
  }

  /** Edits carry the version they started from; a stale one is refused (S-INV-02 ETag concurrency). */
  update(actor: Actor, id: string, version: number, input: ArtworkInput) {
    return this.db.tx(actor, (tx) => this.updateIn(tx, id, version, input));
  }

  private async updateIn(tx: Tx, id: string, version: number, input: ArtworkInput) {
    await mayChangeWork(tx, "inventory.work.write", id);
    await mayWriteStatus(tx, input.status);
    const canPrice = await hasPermission(tx, "inventory.price.write");
    // Cost is written only by people who may also see it.
    const canCost = canPrice && (await hasPermission(tx, "inventory.cost.read"));
    if (input.ownership !== "consigned" && (await tx.query("SELECT 1 FROM artworks WHERE id = $1 AND ownership = 'consigned' AND active_agreement(id) IS NOT NULL", [id])).rowCount) {
      throw new Problem(409, "on_agreement", "This work is on a signed consignment agreement", "Record its return or end the agreement before changing who owns it");
    }
    await this.checkHolds(tx, id, version, input);
    const was = (await tx.query(`SELECT retail_price_minor AS price, ${EDITED} FROM artworks WHERE id = $1`, [id])).rows[0];
    const { rows } = await tx.query(
      `UPDATE artworks SET artist_id = $3, inventory_no = coalesce($4, inventory_no), title = $5, year_made = $6,
              medium = $7, about = $8, category = $9, height_mm = $10, width_mm = $11, depth_mm = $12,
              edition_size = $13, status = $14, ownership = $15,
              retail_price_minor = CASE WHEN $20 AND $22 THEN $16 ELSE retail_price_minor END,
              cost_price_minor = CASE WHEN $21 AND $23 THEN $17 ELSE cost_price_minor END,
              price_visibility = $18, ai_declaration = $19, is_resale = coalesce($24, is_resale),
              export_restriction = coalesce($25, export_restriction), framed_height_mm = $26, framed_width_mm = $27, framed_depth_mm = $28,
              provenance = $29, exhibition_history = $30, history_public = $31, style = $32, subject = $33, version = version + 1, updated_at = now()
        WHERE id = $1 AND version = $2 AND status <> 'archived' RETURNING version, retail_price_minor AS price, ${EDITED}`,
      [
        id, version, input.artist_id, input.inventory_no, input.title, input.year_made, input.medium, input.about,
        input.category, input.height_mm, input.width_mm, input.depth_mm, input.edition_size, input.status,
        input.ownership, input.retail_price_minor ?? null, input.cost_price_minor ?? null, input.price_visibility,
        input.ai_declaration, canPrice, canCost, input.retail_price_minor !== undefined, input.cost_price_minor !== undefined,
        input.is_resale, input.export_restriction, input.framed_height_mm, input.framed_width_mm, input.framed_depth_mm,
        input.provenance, input.exhibition_history, input.history_public, input.style, input.subject,
      ],
    ).catch((e: { code?: string }) => {
      if (e.code === "23505") throw new Problem(409, "inventory_no_taken", "That inventory number is taken");
      if (e.code === "23503") throw new Problem(400, "invalid_request", "The request is not valid", "artist_id is not one of this gallery's artists");
      throw e;
    });
    if (!rows[0]) {
      if (!was) throw NOT_FOUND;
      throw new Problem(409, "stale_version", "Someone else changed this work", await this.since(tx, id, version));
    }
    await syncAvailability(tx, id); // a new edition size may free a copy or use up the last one
    const { version: now, price, ...is } = rows[0];
    const changed = Object.fromEntries(Object.entries(is).flatMap(([k, to]) => (to === was[k] ? [] : [[k, { from: was[k], to }]])));
    if (Object.keys(changed).length) await audit(tx, "artwork.update", "artwork", id, { version: now, changed });
    if (price !== was.price) await audit(tx, "artwork.price", "artwork", id, { from: was.price, to: price, version: now });
    return { id };
  }

  /** What others changed since that version, for the person whose edit is refused (S-INV-02 "with a visible diff"). */
  private async since(tx: Tx, id: string, version: number): Promise<string> {
    const { rows } = await tx.query<{ by: string | null; what: string[] }>(
      `SELECT u.display_name AS by, array_agg(DISTINCT coalesce(k, 'price')) AS what
         FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id LEFT JOIN LATERAL jsonb_object_keys(l.diff->'changed') k ON true
        WHERE l.entity_id = $1 AND l.entity = 'artwork' AND (l.diff->>'version')::int > $2 GROUP BY 1 ORDER BY 1`,
      [id, version],
    );
    const said = rows.map((r) => `${r.by ?? "Someone"} changed ${r.what.map((k) => FIELD_NAMES[k] ?? k).join(", ")}`).join("; ");
    return `${said || "Its availability or place changed"}. Copy what you typed, reload the page, and edit again`;
  }

  /** S-INV-02 the activity of a work: its fields, price, pictures, links, copies, holds, moves and shows. */
  history(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      if (!(await tx.query("SELECT 1 FROM artworks WHERE id = $1", [id])).rowCount) throw NOT_FOUND;
      const [price, cost] = [await hasPermission(tx, "inventory.price.read"), await hasPermission(tx, "inventory.cost.read")];
      // shortcut: the newest 200; add pages when a work's life gets longer.
      const { rows } = await tx.query<{ id: string; at: Date; action: string; by: string | null; diff: Record<string, any> | null; artist: string | null; was_artist: string | null }>(
        `SELECT l.id, l.at, l.action, u.display_name AS by, l.diff, n.name AS artist, o.name AS was_artist
           FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id
           LEFT JOIN artists n ON n.id = (l.diff #>> '{changed,artist_id,to}')::uuid LEFT JOIN artists o ON o.id = (l.diff #>> '{changed,artist_id,from}')::uuid
          WHERE l.tenant_id = app_tenant() AND ((l.diff ? 'artwork_id' AND l.diff->>'artwork_id' = $1::uuid::text) OR l.entity_id = ANY (
                 ARRAY[$1::uuid] || ARRAY(SELECT e.id FROM editions e WHERE e.artwork_id = $1::uuid) || ARRAY(SELECT h.id FROM holds h JOIN editions e ON e.id = h.edition_id WHERE e.artwork_id = $1::uuid)))
          ORDER BY l.at DESC, l.id DESC LIMIT 200`,
        [id],
      );
      const entries = rows.flatMap(({ diff, artist, was_artist, ...e }) => {
        if (e.action.endsWith(".price")) return price ? [{ ...e, changes: [{ field: "price", from: diff?.from ?? null, to: diff?.to ?? diff?.price_minor ?? null }] }] : [];
        const changed = Object.entries((diff?.changed ?? {}) as Record<string, { from: unknown; to: unknown }>).filter(([k]) => k !== "cost_price_minor" || cost);
        if (e.action === "artwork.update" && diff?.changed && !changed.length) return [];
        return [{ ...e, changes: changed.map(([k, c]) => (k === "artist_id" ? { field: "artist", from: was_artist, to: artist } : { field: k, ...c })) }];
      });
      const shows = (
        await tx.query(
          `SELECT DISTINCT s.id, s.title, s.starts_on::text AS starts_on, s.ends_on::text AS ends_on FROM exhibition_works w JOIN exhibitions s ON s.id = w.exhibition_id JOIN editions e ON e.id = w.edition_id
            WHERE e.artwork_id = $1 AND s.cancelled_at IS NULL ORDER BY starts_on DESC, s.id LIMIT 50`,
          [id],
        )
      ).rows;
      return { shows, entries };
    });
  }

  /**
   * S-INV-06 bulk edit: the same change to several works, each through the checks of its own page. With `dryRun` it
   * is all done and then undone, so the preview is what would happen. A work that refuses does not stop the others.
   */
  async bulk(actor: Actor, ids: string[], change: BulkChange, dryRun: boolean) {
    const results: BulkResult[] = [];
    await this.db
      .tx(actor, async (tx) => {
        await requirePermission(tx, "inventory.work.write");
        if (change.price) await requirePermission(tx, "inventory.price.write");
        for (const id of [...ids].sort()) {
          const read = async () => (await tx.query(`SELECT ${COLUMNS} FROM artworks a JOIN artists r ON r.id = a.artist_id WHERE a.id = $1 FOR UPDATE OF a`, [id])).rows[0];
          const before = await read();
          if (!before) throw NOT_FOUND;
          const error = await attempt(tx, async () => {
            if (change.status || change.price_visibility || change.price) {
              const old = before.retail_price_minor as number | null;
              const price = !change.price ? old : "set" in change.price ? change.price.set : old == null ? null : Math.round((old * (100 + change.price.percent)) / 100 / 100) * 100;
              await this.updateIn(tx, id, before.version, {
                ...before, status: change.status ?? before.status, price_visibility: change.price_visibility ?? before.price_visibility, retail_price_minor: price, cost_price_minor: undefined,
              });
            }
            if (change.published !== null) await this.setPublishedIn(tx, id, change.published);
            if (change.archive) await this.setArchivedIn(tx, id, true);
          });
          const after = await read();
          const show = await visibility(tx);
          const brief = (w: typeof before) => show({ status: w.status, price_visibility: w.price_visibility, retail_price_minor: w.retail_price_minor, published: w.published_at !== null });
          results.push({ id, title: before.title, inventory_no: before.inventory_no, currency: before.currency, before: brief(before), after: brief(after), error });
        }
        if (dryRun) throw new DryRun();
      })
      .catch((e: unknown) => {
        if (!(e instanceof DryRun)) throw e;
      });
    return { results };
  }

  /**
   * An edit may not undo a hold or a sale. Marking the work sold ends its holds; any other new availability needs
   * them released first. A work sold on an invoice comes back only through a credit note (§16.2).
   */
  private async checkHolds(tx: Tx, id: string, version: number, input: ArtworkInput) {
    const { rows } = await tx.query<{ status: string }>("SELECT status FROM artworks WHERE id = $1 AND version = $2 FOR UPDATE", [id, version]);
    if (!rows[0]) return; // missing or stale: the update that follows says so
    const changed = rows[0].status !== input.status;
    if (changed && input.status === "on_hold") throw ON_HOLD_IS_SET;
    const sold = (await tx.query<{ copy_no: number }>(`SELECT CASE WHEN e.kind = 'numbered' THEN e.copy_no ELSE 0 END AS copy_no FROM editions e WHERE e.artwork_id = $1 AND ${SOLD}`, [id])).rows;
    if (changed && rows[0].status === "sold" && sold.length) {
      throw new Problem(409, "sold", "This work is sold on an invoice", "Issue a credit note to put it back on sale");
    }
    if (sold.some((s) => s.copy_no > input.edition_size)) throw new Problem(409, "sold", "A copy beyond that edition size is sold");
    const held = await tx.query<{ id: string; copy_no: number }>(
      `SELECT h.id, CASE WHEN e.kind = 'numbered' THEN e.copy_no ELSE 0 END AS copy_no FROM holds h JOIN editions e ON e.id = h.edition_id WHERE e.artwork_id = $1 AND ${LIVE}`,
      [id],
    );
    if (changed && input.status === "sold") {
      for (const h of held.rows) {
        await tx.query("UPDATE holds SET released_at = now(), release_reason = 'sold' WHERE id = $1", [h.id]);
        await audit(tx, "hold.sold", "hold", h.id);
      }
    } else if (changed && held.rowCount) {
      throw new Problem(409, "on_hold", "This work is on hold", "Release the hold before changing its availability");
    } else if (held.rows.some((h) => h.copy_no > input.edition_size)) {
      throw new Problem(409, "on_hold", "A copy beyond that edition size is on hold", "Release the hold first");
    }
  }

  setPublished(actor: Actor, id: string, publish: boolean) {
    return this.db.tx(actor, (tx) => this.setPublishedIn(tx, id, publish));
  }

  /** A new price on its own: how a manager's approved request is carried out (§6.7). */
  async setPriceIn(tx: Tx, id: string, price: number) {
    await requirePermission(tx, "inventory.price.write");
    const { rows } = await tx.query(
      `UPDATE artworks a SET retail_price_minor = $2, version = version + 1, updated_at = now()
         FROM (SELECT id, retail_price_minor FROM artworks WHERE id = $1 FOR UPDATE) old WHERE a.id = old.id AND a.status <> 'archived' RETURNING old.retail_price_minor AS was, a.version`,
      [id, price],
    );
    if (!rows[0]) throw NOT_FOUND;
    await audit(tx, "artwork.price", "artwork", id, { from: rows[0].was, to: price, version: rows[0].version });
    return { id };
  }

  /** Archiving takes a work off every list and its public page. Restoring brings it back as a draft. */
  setArchived(actor: Actor, id: string, archive: boolean) {
    return this.db.tx(actor, (tx) => this.setArchivedIn(tx, id, archive));
  }

  async setArchivedIn(tx: Tx, id: string, archive: boolean) {
    await requirePermission(tx, "inventory.work.archive");
    const work = (await tx.query("SELECT status FROM artworks WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!work) throw NOT_FOUND;
    if ((work.status === "archived") === archive) return { id };
    if (archive) {
      const busy = await tx.query(
        `SELECT 1 FROM editions e WHERE e.artwork_id = $1 AND (EXISTS (SELECT 1 FROM holds h WHERE h.edition_id = e.id AND ${LIVE})
            OR EXISTS (SELECT 1 FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE l.edition_id = e.id AND l.open_sale AND i.status = 'draft'))`,
        [id],
      );
      if (busy.rowCount) throw new Problem(409, "in_use", "This work is on hold or on a draft invoice", "Release the hold or remove it from the draft first");
    }
    await tx.query(
      `UPDATE artworks a SET status = $2, published_at = NULL, version = version + 1, updated_at = now() WHERE id = $1`,
      [id, archive ? "archived" : "draft"],
    );
    if (!archive) {
      // A copy sold on an invoice stays sold.
      await tx.query(`UPDATE artworks a SET status = 'sold' WHERE id = $1 AND edition_size <= (SELECT count(*) FROM editions e WHERE e.artwork_id = a.id AND e.kind = 'numbered' AND ${SOLD})`, [id]);
    }
    await audit(tx, archive ? "artwork.archive" : "artwork.restore", "artwork", id);
    return { id };
  }

  async setPublishedIn(tx: Tx, id: string, publish: boolean) {
    await requirePermission(tx, "inventory.work.publish");
    const work = (await tx.query("SELECT * FROM artworks WHERE id = $1 AND status <> 'archived' FOR UPDATE", [id])).rows[0];
    if (!work) throw NOT_FOUND;
    if (publish) {
      const images = (await tx.query("SELECT 1 FROM media WHERE subject_type = 'artwork' AND subject_id = $1 AND kind = 'image' AND media_open(media)", [id])).rowCount ?? 0;
      const missing = missingToPublish(work, images);
      if (missing.length) throw new Problem(422, "not_ready", "This work cannot be published yet", `Add ${missing.join(", ")}`);
    }
    await tx.query(`UPDATE artworks SET published_at = ${publish ? "coalesce(published_at, now())" : "NULL"}, updated_at = now() WHERE id = $1`, [id]);
    await audit(tx, publish ? "artwork.publish" : "artwork.unpublish", "artwork", id);
    return { id, published: publish, slug: work.slug };
  }

  // --- images (S-INV-04; bible: /v1/media presign and complete) ---------------------------------------

  presign(actor: Actor, subject: Pictured, subjectId: string) {
    const account = cloudinary();
    return this.db.tx(actor, async (tx) => {
      await mayPicture(tx, subject, subjectId);
      return uploadForm(account, `${actor.tenantId}/${subjectId}/${uuidv7()}`);
    });
  }

  /** Records an upload the browser made. */
  addImage(actor: Actor, subject: Pictured, subjectId: string, image: NewImage & ImageFacts) {
    confirmUpload(actor, subjectId, image);
    const role = (subject === "artwork" && image.role) || "view";
    return this.db.tx(actor, async (tx) => {
      await mayPicture(tx, subject, subjectId);
      const id = uuidv7();
      await tx.query(
        `INSERT INTO media (id, tenant_id, subject_type, subject_id, kind, storage_key, sha256, width_px, height_px, alt_text, credit, role, visibility, sort_order)
         SELECT $1, app_tenant(), $9, $2, 'image', $3, decode($4, 'hex'), $5, $6, $7, $8, $10, $11,
                coalesce(max(sort_order) + 1, 0) FROM media WHERE subject_type = $9 AND subject_id = $2
         ON CONFLICT (storage_key) DO NOTHING`,
        [id, subjectId, image.public_id, image.sha256, image.width, image.height, image.alt_text, image.credit, subject, role, role === "condition" ? "private" : "public"],
      );
      // S-INV-03 duplicate warning by image hash.
      const duplicates = await tx.query(
        `SELECT DISTINCT a.id, a.title, a.inventory_no FROM media m JOIN artworks a ON a.id = m.subject_id
          WHERE m.subject_type = 'artwork' AND m.sha256 = decode($1, 'hex') AND a.id <> $2`,
        [image.sha256, subjectId],
      );
      await audit(tx, "media.create", "media", id, { [`${subject}_id`]: subjectId, storage_key: image.public_id });
      return { id, duplicates: duplicates.rows };
    });
  }

  updateImage(actor: Actor, id: string, facts: ImageFacts) {
    return this.db.tx(actor, async (tx) => {
      const { subject_type, subject_id, ...was } = await mayChangeImage(tx, id);
      const now: ImageFacts = { ...was, alt_text: facts.alt_text, credit: facts.credit };
      if (subject_type === "artwork") {
        Object.assign(now, Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined)));
        // S-INV-04 "condition images default to private": opening one takes a second, deliberate save.
        if (now.role === "condition" && was.role !== "condition") now.visibility = "private";
      }
      await tx.query("UPDATE media SET alt_text = $2, credit = $3, role = $4, visibility = $5, rights_status = $6, rights_expires_on = $7 WHERE id = $1", [id, now.alt_text, now.credit, now.role, now.visibility, now.rights_status, now.rights_expires_on]);
      await audit(tx, "media.update", "media", id, { ...now, [`${subject_type}_id`]: subject_id });
      return { id, visibility: now.visibility };
    });
  }

  /** Another file in the same place: words, order and the links that use it as their cover stay. */
  replaceImage(actor: Actor, id: string, image: NewImage) {
    return this.db.tx(actor, async (tx) => {
      const { subject_type, subject_id } = await mayChangeImage(tx, id);
      confirmUpload(actor, subject_id, image);
      const { rowCount } = await tx.query(
        `UPDATE media SET storage_key = $2, sha256 = decode($3, 'hex'), width_px = $4, height_px = $5
          WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM media o WHERE o.storage_key = $2)`,
        [id, image.public_id, image.sha256, image.width, image.height],
      );
      if (!rowCount) throw new Problem(409, "upload_used", "This upload is already in use", "Upload the image again");
      await audit(tx, "media.replace", "media", id, { storage_key: image.public_id, [`${subject_type}_id`]: subject_id });
      return { id };
    });
  }

  /** The first picture that is not private is the main one: on the public page and the share card. */
  moveImage(actor: Actor, id: string, to: "first" | "earlier" | "later") {
    return this.db.tx(actor, async (tx) => {
      const { subject_type, subject_id } = await mayChangeImage(tx, id);
      const ids = (await tx.query<{ id: string }>("SELECT id FROM media WHERE subject_type = $1 AND subject_id = $2 ORDER BY sort_order, id FOR UPDATE", [subject_type, subject_id])).rows.map((m) => m.id);
      const at = ids.indexOf(id);
      ids.splice(at, 1);
      ids.splice(to === "first" ? 0 : Math.max(0, at + (to === "later" ? 1 : -1)), 0, id);
      await tx.query("UPDATE media SET sort_order = x.n FROM unnest($1::uuid[]) WITH ORDINALITY x(id, n) WHERE media.id = x.id", [ids]);
      await audit(tx, "media.reorder", "media", id, { [`${subject_type}_id`]: subject_id });
      return { id };
    });
  }

  /** shortcut: the Cloudinary file stays; a cleanup job removes files no media row points to. */
  removeImage(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await mayChangeImage(tx, id);
      const { rows } = await tx.query<{ subject_type: string; subject_id: string }>("DELETE FROM media WHERE id = $1 RETURNING subject_type, subject_id", [id]);
      if (!rows[0]) throw NOT_FOUND;
      await audit(tx, "media.delete", "media", id, { [`${rows[0].subject_type}_id`]: rows[0].subject_id });
      return { id };
    });
  }

  // --- public ----------------------------------------------------------------------------------------

  async viewed(actor: Actor, slug: string) {
    await this.db.tx(actor, (tx) => tx.query("SELECT artwork_viewed($1)", [slug]));
  }

  /** S-PUB-03 for visitors, by slug or (from a short link) by id. Unpublished is 404, archived 410. */
  async publicWork(slug: string | null, id: string | null = null) {
    const { work, links } = await this.db.tx({}, async (tx) => {
      const found = (await tx.query("SELECT public_artwork($1, $2) AS w", [slug, id])).rows[0]?.w;
      return { work: found, links: await publicLinks(tx, slug, id, false) };
    });
    if (!work) throw new Problem(404, "not_found", "Not found");
    if (work.gone) throw new Problem(410, "gone", "This work is no longer listed");
    return {
      ...work,
      links,
      images: work.images.map(({ key, ...m }: { key: string }) => ({ ...m, thumb: url(key, "thumb"), large: url(key, "large"), zoom: url(key, "zoom") })),
    };
  }
}

/** Refuses unless the person may change the pictures of this record. A post's belong to whoever may write the post. */
async function mayPicture(tx: Tx, subject: Pictured, subjectId: string): Promise<void> {
  if (subject === "post") return editPost(tx, subjectId);
  await (subject === "artwork" ? mayChangeWork(tx, "inventory.media.write", subjectId) : requirePermission(tx, "inventory.media.write"));
  if (!(await tx.query(`SELECT 1 FROM ${PICTURED[subject]} WHERE id = $1`, [subjectId])).rowCount) throw NOT_FOUND;
}

/** The picture as it is, for whoever may change it. */
async function mayChangeImage(tx: Tx, id: string): Promise<{ subject_type: string; subject_id: string } & Required<ImageFacts>> {
  const image = (await tx.query("SELECT subject_type, subject_id, alt_text, credit, role, visibility, rights_status, rights_expires_on::text AS rights_expires_on FROM media WHERE id = $1", [id])).rows[0];
  if (image?.subject_type === "post") await editPost(tx, image.subject_id);
  else if (image?.subject_type === "artwork") await mayChangeWork(tx, "inventory.media.write", image.subject_id);
  else await requirePermission(tx, "inventory.media.write");
  if (!image) throw NOT_FOUND;
  return image;
}

/** Cloudinary's signature proves the upload; the id proves where it belongs. */
function confirmUpload(actor: Actor, subjectId: string, image: NewImage): void {
  if (!image.public_id.startsWith(`${actor.tenantId}/${subjectId}/`) || !verifyUpload(cloudinary(), image.public_id, image.version, image.signature)) {
    throw new Problem(400, "invalid_upload", "This upload could not be confirmed", "Upload the image again");
  }
}
