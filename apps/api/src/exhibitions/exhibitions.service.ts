import { Injectable } from "@nestjs/common";
import { hasPermission, requirePermission } from "../access/access.js";
import { slugify, withSuffix } from "../account/slug.js";
import { Problem } from "../common/problem.js";
import { attempt } from "../db/attempt.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { picture } from "../presence/cards.js";
import type { Place } from "../presence/public.service.js";
import { copyRow, LIVE, SOLD, type Copy } from "../sales/availability.js";

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const MAX_WORKS = 500;

export interface ShowInput {
  title: string;
  starts_on: string;
  ends_on: string;
  preview_on: string | null;
  /** Local time at the venue, "2027-01-05T18:30". */
  opening_at: string | null;
  curator: string | null;
  statement: string | null;
  credits: string | null;
  place_id: string | null;
  venue_name: string | null;
  venue_address: string | null;
  venue_city: string | null;
  venue_timezone: string;
}

const STATE = "CASE WHEN s.cancelled_at IS NOT NULL THEN 'cancelled' WHEN today_in(s.venue_timezone) < s.starts_on THEN 'upcoming' WHEN today_in(s.venue_timezone) > s.ends_on THEN 'past' ELSE 'open' END AS state";

/** S-EXH-02, R1: details, works checklist and public page. */
@Injectable()
export class ExhibitionsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      return (
        await tx.query(
          `SELECT s.id, s.title, s.starts_on::text, s.ends_on::text, s.venue_name, s.venue_city, s.published_at IS NOT NULL AS published, ${STATE},
                  (SELECT count(*)::int FROM exhibition_works w WHERE w.exhibition_id = s.id) AS works
             FROM exhibitions s ORDER BY s.starts_on DESC, s.id DESC LIMIT 500`,
        )
      ).rows;
    });
  }

  create(actor: Actor, input: Pick<ShowInput, "title" | "starts_on" | "ends_on">) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "exhibition.project.write");
      const place = (await this.places(tx))[0];
      const id = uuidv7();
      for (let slug = slugify(input.title), attempt = 0; ; slug = withSuffix(slugify(input.title)), attempt++) {
        const { rowCount } = await tx.query(
          `INSERT INTO exhibitions (id, tenant_id, slug, title, starts_on, ends_on, place_id, venue_name, venue_address, venue_city, venue_timezone)
           VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (slug) DO NOTHING`,
          [id, slug, input.title, input.starts_on, input.ends_on, place?.id ?? null, place?.name ?? null, place?.address ?? null, place?.city ?? null, place?.timezone ?? "Asia/Kolkata"],
        );
        if (rowCount) break;
        if (attempt === 4) throw new Error(`no free address for ${slug}`);
      }
      await audit(tx, "exhibition.create", "exhibition", id, { title: input.title });
      return { id };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const show = (
        await tx.query(
          `SELECT s.id, s.slug, s.title, s.starts_on::text, s.ends_on::text, s.preview_on::text, to_char(s.opening_at AT TIME ZONE s.venue_timezone, 'YYYY-MM-DD"T"HH24:MI') AS opening_at,
                  s.curator, s.statement, s.credits, s.place_id, s.venue_name, s.venue_address, s.venue_city, s.venue_timezone, s.published_at IS NOT NULL AS published, s.version, ${STATE}
             FROM exhibitions s WHERE s.id = $1`,
          [id],
        )
      ).rows[0];
      if (!show) throw NOT_FOUND;
      const images = (await tx.query("SELECT id, storage_key, alt_text, credit FROM media WHERE subject_type = 'show' AND subject_id = $1 ORDER BY sort_order, id", [id])).rows;
      return {
        ...show,
        works: await this.works(tx, id),
        images: images.map(({ storage_key, ...m }) => ({ ...m, thumb: picture(storage_key, "thumb") })),
        places: (await this.places(tx)).map(({ id, name, address, city }) => ({ id, name, address, city })),
        gallery_public: Boolean((await tx.query("SELECT 1 FROM gallery_profiles WHERE tenant_id = app_tenant() AND state = 'published'")).rowCount),
        may: { edit: await hasPermission(tx, "exhibition.project.write"), publish: await this.mayPublish(tx) },
      };
    });
  }

  update(actor: Actor, id: string, version: number, input: ShowInput) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "exhibition.project.write");
      const place = input.place_id ? (await this.places(tx)).find((p) => p.id === input.place_id) : null;
      if (input.place_id && !place) throw new Problem(400, "invalid_request", "The request is not valid", "place_id is not one of the gallery's public places");
      const venue = place ?? { name: input.venue_name, address: input.venue_address, city: input.venue_city, timezone: input.venue_timezone };
      const { rowCount } = await tx.query(
        `UPDATE exhibitions SET title = $3, starts_on = $4, ends_on = $5, preview_on = $6, opening_at = $7::timestamp AT TIME ZONE $15, curator = $8, statement = $9, credits = $10, place_id = $11,
                venue_name = $12, venue_address = $13, venue_city = $14, venue_timezone = $15, version = version + 1, updated_at = now()
          WHERE id = $1 AND version = $2 AND cancelled_at IS NULL AND (published_at IS NULL OR $13::text IS NOT NULL)`,
        [id, version, input.title, input.starts_on, input.ends_on, input.preview_on, input.opening_at, input.curator, input.statement, input.credits, input.place_id, venue.name, venue.address, venue.city, venue.timezone],
      );
      if (!rowCount) {
        const now = (await tx.query("SELECT version, cancelled_at FROM exhibitions WHERE id = $1", [id])).rows[0];
        if (!now) throw NOT_FOUND;
        if (now.cancelled_at) throw CANCELLED;
        if (now.version === version) throw new Problem(422, "venue_missing", "A public show needs an address");
        throw new Problem(409, "stale_version", "Someone else changed this show", "Reload the page and make your change again");
      }
      await audit(tx, "exhibition.update", "exhibition", id, { title: input.title, starts_on: input.starts_on, ends_on: input.ends_on });
      return { id, warnings: (await this.works(tx, id)).filter((w) => w.shows.length).map((w) => `${w.title} is also in ${w.shows.join(", ")}`) };
    });
  }

  /** Adds a copy at the end of the checklist. Held, lent and double-booked works are flagged, never refused (§7.4). */
  addWork(actor: Actor, id: string, artworkId: string, copy: Copy) {
    return this.db.tx(actor, (tx) => this.addWorkIn(tx, id, artworkId, copy));
  }

  /** The first copy of each; one that cannot come says why. */
  addWorks(actor: Actor, id: string, artworkIds: string[]) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "exhibition.project.write");
      await this.open(tx, id);
      // All locked in one order, so two people doing this at once never wait for each other.
      const works = new Map((await tx.query<{ id: string; title: string }>("SELECT id, title FROM artworks WHERE id = ANY ($1) ORDER BY id FOR UPDATE", [artworkIds])).rows.map((w) => [w.id, w.title]));
      if (works.size !== artworkIds.length) throw NOT_FOUND;
      const results: { id: string; title: string; error: string | null }[] = [];
      for (const artworkId of artworkIds) {
        results.push({ id: artworkId, title: works.get(artworkId)!, error: await attempt(tx, () => this.addWorkIn(tx, id, artworkId, { kind: "numbered", no: 1 })) });
      }
      return { results };
    });
  }

  private async addWorkIn(tx: Tx, id: string, artworkId: string, copy: Copy) {
    await requirePermission(tx, "exhibition.project.write");
    await this.open(tx, id);
    if (!(await tx.query("SELECT 1 FROM artworks WHERE id = $1 AND status <> 'archived' FOR UPDATE", [artworkId])).rowCount) throw NOT_FOUND;
    const { n, last } = (await tx.query("SELECT count(*)::int AS n, coalesce(max(position), 0) AS last FROM exhibition_works WHERE exhibition_id = $1", [id])).rows[0];
    if (n >= MAX_WORKS) throw new Problem(409, "too_many_works", `A show holds up to ${MAX_WORKS} works`);
    const edition = await copyRow(tx, artworkId, copy);
    const { rowCount } = await tx.query("INSERT INTO exhibition_works (tenant_id, exhibition_id, edition_id, position) VALUES (app_tenant(), $1, $2, $3) ON CONFLICT DO NOTHING", [id, edition, last + 1]);
    if (!rowCount) throw new Problem(409, "already_in_show", "This copy is in the show already");
    await audit(tx, "exhibition.work_added", "exhibition", id, { artwork_id: artworkId, copy });
    return { warnings: warnings((await this.works(tx, id)).find((w) => w.edition_id === edition)!) };
  }

  removeWork(actor: Actor, id: string, editionId: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "exhibition.project.write");
      const { rowCount } = await tx.query("DELETE FROM exhibition_works WHERE exhibition_id = $1 AND edition_id = $2", [id, editionId]);
      if (!rowCount) throw NOT_FOUND;
      await audit(tx, "exhibition.work_removed", "exhibition", id, { edition_id: editionId });
      return { id };
    });
  }

  /** Swaps a work with its neighbour in the hanging order. */
  moveWork(actor: Actor, id: string, editionId: string, up: boolean) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "exhibition.project.write");
      await this.open(tx, id);
      const order = (await tx.query("SELECT edition_id FROM exhibition_works WHERE exhibition_id = $1 ORDER BY position, edition_id", [id])).rows.map((r) => r.edition_id as string);
      const at = order.indexOf(editionId);
      if (at < 0) throw NOT_FOUND;
      const to = up ? at - 1 : at + 1;
      if (order[to]) {
        [order[at], order[to]] = [order[to]!, order[at]!];
        await tx.query("UPDATE exhibition_works w SET position = o.n FROM unnest($2::uuid[]) WITH ORDINALITY o(id, n) WHERE w.exhibition_id = $1 AND w.edition_id = o.id", [id, order]);
      }
      return { id };
    });
  }

  setPublished(actor: Actor, id: string, publish: boolean) {
    return this.db.tx(actor, async (tx) => {
      if (!(await this.mayPublish(tx))) await requirePermission(tx, "exhibition.project.write");
      const show = await this.open(tx, id);
      if (publish && !show.venue_address) throw new Problem(422, "venue_missing", "The show cannot be published yet", "Add where it takes place");
      await tx.query("UPDATE exhibitions SET published_at = CASE WHEN $2 THEN coalesce(published_at, now()) END, updated_at = now() WHERE id = $1", [id, publish]);
      await audit(tx, publish ? "exhibition.publish" : "exhibition.unpublish", "exhibition", id);
      return { id, slug: show.slug };
    });
  }

  /** shortcut: holds are not tied to a show and there are no guests yet, so cancelling only takes the page down; release and notify with events (R2). */
  cancel(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "exhibition.project.write");
      await this.open(tx, id);
      await tx.query("UPDATE exhibitions SET cancelled_at = now(), published_at = NULL, updated_at = now() WHERE id = $1", [id]);
      await audit(tx, "exhibition.cancel", "exhibition", id);
      return { id };
    });
  }

  private async open(tx: Tx, id: string) {
    const show = (await tx.query("SELECT slug, venue_address, cancelled_at FROM exhibitions WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!show) throw NOT_FOUND;
    if (show.cancelled_at) throw CANCELLED;
    return show;
  }

  /** §7.4 step 4: marketing publishes the page the curator prepared. */
  private async mayPublish(tx: Tx) {
    return (await hasPermission(tx, "exhibition.project.write")) || (await hasPermission(tx, "presence.profile.write"));
  }

  /** The gallery's own public places, with an address. */
  private async places(tx: Tx): Promise<Place[]> {
    const { rows } = await tx.query("SELECT places FROM gallery_profiles WHERE tenant_id = app_tenant()");
    return ((rows[0]?.places ?? []) as Place[]).filter((p) => p.address);
  }

  private async works(tx: Tx, id: string): Promise<ShowWork[]> {
    const { rows } = await tx.query(
      `SELECT e.id AS edition_id, a.id AS artwork_id, a.title, a.inventory_no, r.name AS artist, a.status, a.ownership, a.published_at IS NOT NULL AS published, a.edition_size, e.kind, e.copy_no,
              EXISTS (SELECT 1 FROM holds h WHERE h.edition_id = e.id AND ${LIVE}) AS held, ${SOLD} AS sold,
              ARRAY(SELECT o.title FROM exhibition_works ow JOIN exhibitions o ON o.id = ow.exhibition_id
                     WHERE ow.edition_id = e.id AND o.id <> s.id AND o.cancelled_at IS NULL AND o.starts_on <= s.ends_on AND o.ends_on >= s.starts_on ORDER BY o.starts_on) AS shows,
              (SELECT m.storage_key FROM media m WHERE m.subject_type = 'artwork' AND m.subject_id = a.id AND m.kind = 'image' ORDER BY m.sort_order, m.id LIMIT 1) AS image_key
         FROM exhibition_works w JOIN exhibitions s ON s.id = w.exhibition_id JOIN editions e ON e.id = w.edition_id
         JOIN artworks a ON a.id = e.artwork_id JOIN artists r ON r.id = a.artist_id
        WHERE w.exhibition_id = $1 ORDER BY w.position, e.id`,
      [id],
    );
    return rows.map(({ image_key, ...w }) => ({ ...w, thumb: picture(image_key, "thumb"), warnings: warnings(w) }));
  }
}

const CANCELLED = new Problem(409, "cancelled", "This show is cancelled");

interface ShowWork {
  edition_id: string;
  title: string;
  shows: string[];
  held: boolean;
  status: string;
  ownership: string;
  published: boolean;
  warnings: string[];
}

/** What the curator has to know about a work in the show (§7.4, S-EXH-02). */
function warnings(w: Omit<ShowWork, "warnings">): string[] {
  return [
    w.held && "On hold",
    w.status === "on_loan" && "On loan elsewhere",
    w.ownership === "loan_in" && "Borrowed",
    w.shows.length > 0 && `Also in ${w.shows.join(", ")} at the same time`,
    !w.published && "Not published, so visitors will not see it",
  ].filter((t): t is string => Boolean(t));
}
