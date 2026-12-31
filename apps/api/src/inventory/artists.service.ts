import { Injectable } from "@nestjs/common";
import { beyondTeam, hasPermission, mayDraft, ownOnly, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { STATE } from "../consignments/consignments.service.js";
import { checkContact, VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { today } from "../finance/tax.js";
import { imageUrl } from "./cloudinary.js";

export const REPRESENTATIONS = ["represented", "shown", "former"] as const;
export const ENTRY_KINDS = ["solo_show", "group_show", "award", "residency", "education", "collection", "press"] as const;

export interface ArtistInput {
  name: string;
  /** Other spellings and names people search for. */
  also_known: string | null;
  birth_year: number | null;
  death_year: number | null;
  city: string | null;
  bio: string | null;
  website: string | null;
  instagram: string | null;
  representation: (typeof REPRESENTATIONS)[number];
  art_treasure: boolean;
  notes: string | null;
  /** undefined: not sent, so it stays. */
  artist_share_bps?: number | null;
}

export interface ArtistEntry {
  kind: (typeof ENTRY_KINDS)[number];
  title: string;
  place: string | null;
  year: number | null;
  url: string | null;
}

const COLUMNS = ["name", "also_known", "birth_year", "death_year", "city", "bio", "website", "instagram", "representation", "art_treasure", "notes"] as const;
const NOT_FOUND = new Problem(404, "not_found", "Not found");
const SHARE = "The usual share is set by those who may write agreements";
/** Statements and balances: as on the payouts screen. */
const seesMoney = async (tx: Tx) => (await hasPermission(tx, "finance.payout.prepare")) || (await hasPermission(tx, "finance.payout.release"));

/**
 * S-ART-01/02 artists, CON-011 CV and press. §6.5 has no artist permissions, so the inventory ones apply; agreements, balances and
 * the contact show only to those who may open them elsewhere.
 * shortcut: a CV entry is removed and added again, not edited.
 */
@Injectable()
export class ArtistsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, q: string | null, representation: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const { rows } = await tx.query(
        `SELECT r.id, r.name, r.birth_year, r.death_year, r.representation, w.*,
                (SELECT count(*)::int FROM consignments c WHERE $3 AND c.artist_id = r.id AND c.status = 'signed' AND (c.ends_on IS NULL OR c.ends_on >= $4::date)) AS agreements,
                CASE WHEN $5 THEN (SELECT coalesce(sum(s.amount_minor), 0)::bigint FROM consigned_sales s WHERE s.payee_id = r.id AND s.state IN ('due','reversal')) END AS due_minor
           FROM artists r, LATERAL (
                SELECT count(*)::int AS works, count(*) FILTER (WHERE a.ownership = 'consigned' AND a.status NOT IN ('sold','returned'))::int AS consigned, count(*) FILTER (WHERE a.status = 'sold')::int AS sold,
                       count(*) FILTER (WHERE a.ownership = 'consigned' AND a.status NOT IN ('sold','returned') AND active_agreement(a.id) IS NULL)::int AS uncovered
                  FROM artworks a WHERE a.artist_id = r.id AND a.status <> 'archived') w
          WHERE ($1::text IS NULL OR r.name ILIKE '%' || $1 || '%') AND ($2::text IS NULL OR r.representation = $2)
          ORDER BY lower(r.name), r.id LIMIT 500`,
        [q, representation, await beyondTeam(tx, "consignment.agreement.read"), today(), await seesMoney(tx)],
      );
      return rows;
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const artist = (await tx.query(`SELECT id, ${COLUMNS.join(", ")}, artist_share_bps, contact_id, estate, identity_id, art_treasure(name) AS listed_treasure FROM artists WHERE id = $1`, [id])).rows[0];
      if (!artist) throw NOT_FOUND;
      const works = await tx.query(
        `SELECT id, inventory_no, title, year_made, status, published_at,
                ownership = 'consigned' AND status NOT IN ('sold','returned') AND active_agreement(id) IS NULL AS no_agreement FROM artworks
          WHERE artist_id = $1 AND status <> 'archived' ORDER BY created_at DESC`,
        [id],
      );
      // §11.5: the public page these works appear on, who else shows the artist, and other pages that may be the same person.
      const { identity_id, artist_share_bps, contact_id, ...record } = artist;
      const page = (
        await tx.query("SELECT min(slug) AS slug, coalesce(array_agg(gallery_name ORDER BY gallery_name) FILTER (WHERE tenant_id <> app_tenant()), '{}') AS others FROM listed_artists WHERE identity_id = $1", [identity_id])
      ).rows[0];
      const matches = (await tx.query("SELECT * FROM artist_matches($1, $2) WHERE identity_id <> $3", [artist.name, artist.birth_year, identity_id])).rows;
      const entries = (await tx.query("SELECT id, kind, title, place, year, url FROM artist_entries WHERE artist_id = $1 ORDER BY kind, year DESC NULLS LAST, lower(title), id", [id])).rows;
      const shows = (
        await tx.query(
          `SELECT s.id, s.title, s.starts_on::text AS starts_on, s.ends_on::text AS ends_on, s.cancelled_at IS NOT NULL AS cancelled FROM exhibitions s
            WHERE EXISTS (SELECT 1 FROM exhibition_works x JOIN editions e ON e.id = x.edition_id JOIN artworks a ON a.id = e.artwork_id WHERE x.exhibition_id = s.id AND a.artist_id = $1) ORDER BY s.starts_on DESC LIMIT 50`,
          [id],
        )
      ).rows;
      const images = (await tx.query("SELECT id, storage_key, alt_text, credit FROM media WHERE subject_type = 'artist' AND subject_id = $1 ORDER BY sort_order, id", [id])).rows;
      const contact =
        contact_id && (await hasPermission(tx, "crm.contact.read"))
          ? (
              await tx.query(
                `SELECT c.id, c.full_name, c.email, c.phone, (SELECT max(v.created_at) FROM activities v WHERE v.contact_id = c.id AND v.kind = 'visit') AS last_visit
                   FROM contacts o JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) WHERE o.id = $1 AND c.erased_at IS NULL AND ${VISIBLE("$2")}`,
                [contact_id, await ownOnly(tx, "crm.contact.read")],
              )
            ).rows[0]
          : null;
      const agreements = (await beyondTeam(tx, "consignment.agreement.read"))
        ? (await tx.query(`SELECT c.id, c.reference, ${STATE} AS state, c.starts_on::text AS starts_on, c.ends_on::text AS ends_on, c.artist_share_bps FROM consignments c WHERE c.artist_id = $1 AND c.status <> 'replaced' ORDER BY c.id DESC LIMIT 50`, [id])).rows
        : null;
      const money = (await seesMoney(tx))
        ? {
            ...(
              await tx.query(
                `SELECT coalesce(sum(amount_minor) FILTER (WHERE state IN ('due','reversal')), 0)::bigint AS due_minor, coalesce(sum(amount_minor) FILTER (WHERE state IN ('unpaid','window')), 0)::bigint AS later_minor,
                        coalesce(sum(amount_minor) FILTER (WHERE state = 'held'), 0)::bigint AS held_minor FROM consigned_sales WHERE payee_id = $1`,
                [id],
              )
            ).rows[0],
            statements: (await tx.query("SELECT id, number, net_minor, status, paid_on::text AS paid_on FROM payouts WHERE artist_id = $1 AND status <> 'cancelled' ORDER BY id DESC LIMIT 20", [id])).rows,
          }
        : null;
      return {
        ...record, ...(agreements && { artist_share_bps }), works: works.rows, page, matches, entries, shows, contact: contact ?? null, agreements, money,
        images: images.map(({ storage_key, ...m }) => ({ ...m, thumb: config.cloudinary ? imageUrl(config.cloudinary, storage_key, "thumb") : null })),
      };
    });
  }

  /**
   * §11.5: a person says this artist is the one on another public page; null gives the record a page of its own again.
   * Nothing merges by itself, and each gallery keeps its own record, works and prices.
   */
  join(actor: Actor, id: string, identityId: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      const artist = (await tx.query("SELECT name, birth_year, identity_id FROM artists WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!artist) throw NOT_FOUND;
      if (identityId) {
        const { rowCount } = await tx.query("SELECT 1 FROM artist_matches($1, $2) WHERE identity_id = $3", [artist.name, artist.birth_year, identityId]);
        if (!rowCount) throw new Problem(400, "invalid_request", "The request is not valid", "That page is not a match for this artist");
      }
      await tx.query("UPDATE artists SET identity_id = $2 WHERE id = $1", [id, identityId]);
      await audit(tx, identityId ? "artist.join" : "artist.separate", "artist", id, { from: artist.identity_id, to: identityId });
      return { id };
    });
  }

  /** S-ART-01: pairs that may be one artist entered twice. */
  alike(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      return (await tx.query("SELECT * FROM alike_artists()")).rows;
    });
  }

  /** `otherId` ends up in `id` and is gone. */
  merge(actor: Actor, id: string, otherId: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      const other = (await tx.query("SELECT name FROM artists WHERE id = $1", [otherId])).rows[0];
      const { result } = (await tx.query("SELECT merge_artists($1, $2) AS result", [id, otherId])).rows[0];
      if (result === "not_found") throw NOT_FOUND;
      if (result === "has_papers") throw new Problem(409, "has_papers", `${other.name} has agreements, payouts or a bank account`, "These cannot move to another record. Keep that one and merge the other into it");
      if (result === "both_have_papers") throw new Problem(409, "both_have_papers", "Both have agreements, payouts or a bank account", "Those name the person they were made with, so these two cannot become one");
      await audit(tx, "artist.merge", "artist", id, { other: otherId, name: other.name });
      return { id };
    });
  }

  /** Also for those who only prepare works: a draft needs its artist. */
  create(actor: Actor, input: ArtistInput) {
    return this.db.tx(actor, async (tx) => {
      if (!(await mayDraft(tx, "inventory.work.write"))) await requirePermission(tx, "inventory.work.write");
      const id = uuidv7();
      await tx.query(`INSERT INTO artists (id, tenant_id, ${COLUMNS.join(", ")}) VALUES ($1, app_tenant(), ${COLUMNS.map((_, i) => `$${i + 2}`).join(", ")})`, [id, ...COLUMNS.map((c) => input[c])]);
      await this.share(tx, id, input);
      await audit(tx, "artist.create", "artist", id, input);
      return { id, ...input };
    });
  }

  update(actor: Actor, id: string, input: ArtistInput) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      const { rowCount } = await tx.query(`UPDATE artists SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...COLUMNS.map((c) => input[c])]);
      if (!rowCount) throw NOT_FOUND;
      await this.share(tx, id, input);
      await audit(tx, "artist.update", "artist", id, input);
      return { id, ...input };
    });
  }

  private async share(tx: Tx, id: string, input: ArtistInput) {
    if (input.artist_share_bps === undefined) return;
    if (!(await hasPermission(tx, "consignment.agreement.write"))) throw new Problem(403, "forbidden", SHARE);
    await tx.query("UPDATE artists SET artist_share_bps = $2 WHERE id = $1", [id, input.artist_share_bps]);
  }

  /** Whom to write to: the artist, or with `estate` those who act for them. */
  setContact(actor: Actor, id: string, contactId: string | null, estate: boolean) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      if (contactId) await checkContact(tx, contactId);
      const { rowCount } = await tx.query("UPDATE artists SET contact_id = $2, estate = $3 WHERE id = $1", [id, contactId, contactId !== null && estate]);
      if (!rowCount) throw NOT_FOUND;
      await audit(tx, "artist.contact", "artist", id, { contact_id: contactId, estate });
      return { id };
    });
  }

  addEntry(actor: Actor, id: string, entry: ArtistEntry) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      const count = (await tx.query<{ n: number }>("SELECT (SELECT count(*)::int FROM artist_entries WHERE artist_id = r.id) AS n FROM artists r WHERE r.id = $1 FOR UPDATE", [id])).rows[0]?.n;
      if (count === undefined) throw NOT_FOUND;
      if (count >= 300) throw new Problem(409, "too_many", "A CV holds up to 300 entries");
      const entryId = uuidv7();
      await tx.query("INSERT INTO artist_entries (id, tenant_id, artist_id, kind, title, place, year, url) VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7)", [entryId, id, entry.kind, entry.title, entry.place, entry.year, entry.url]);
      await audit(tx, "artist.entry_add", "artist", id, entry);
      return { id: entryId };
    });
  }

  removeEntry(actor: Actor, id: string, entryId: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      const gone = (await tx.query("DELETE FROM artist_entries WHERE id = $1 AND artist_id = $2 RETURNING kind, title", [entryId, id])).rows[0];
      if (!gone) throw NOT_FOUND;
      await audit(tx, "artist.entry_remove", "artist", id, gone);
      return { id };
    });
  }
}
