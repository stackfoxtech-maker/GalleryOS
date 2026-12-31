import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";

export interface ArtistInput {
  name: string;
  birth_year: number | null;
  bio: string | null;
}

/**
 * S-ART-01/02 artists. §6.5 has no artist permissions, so the inventory ones apply.
 * shortcut: no representation status, agreements, balances, statements or export flag yet; they come with
 * consignments (S-CSG) and finance.
 */
@Injectable()
export class ArtistsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, q: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const { rows } = await tx.query(
        `SELECT r.id, r.name, r.birth_year, count(a.id)::int AS works
           FROM artists r LEFT JOIN artworks a ON a.artist_id = r.id AND a.status <> 'archived'
          WHERE $1::text IS NULL OR r.name ILIKE '%' || $1 || '%'
          GROUP BY r.id ORDER BY lower(r.name), r.id LIMIT 500`,
        [q],
      );
      return rows;
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const artist = (await tx.query("SELECT id, name, birth_year, bio, identity_id FROM artists WHERE id = $1", [id])).rows[0];
      if (!artist) throw new Problem(404, "not_found", "Not found");
      const works = await tx.query(
        `SELECT id, inventory_no, title, year_made, status, published_at,
                ownership = 'consigned' AND status NOT IN ('sold','returned') AND active_agreement(id) IS NULL AS no_agreement FROM artworks
          WHERE artist_id = $1 AND status <> 'archived' ORDER BY created_at DESC`,
        [id],
      );
      // §11.5: the public page these works appear on, who else shows the artist, and other pages that may be the same person.
      const { identity_id, ...record } = artist;
      const page = (
        await tx.query("SELECT min(slug) AS slug, coalesce(array_agg(gallery_name ORDER BY gallery_name) FILTER (WHERE tenant_id <> app_tenant()), '{}') AS others FROM listed_artists WHERE identity_id = $1", [identity_id])
      ).rows[0];
      const matches = (await tx.query("SELECT * FROM artist_matches($1, $2) WHERE identity_id <> $3", [artist.name, artist.birth_year, identity_id])).rows;
      return { ...record, works: works.rows, page, matches };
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
      if (!artist) throw new Problem(404, "not_found", "Not found");
      if (identityId) {
        const { rowCount } = await tx.query("SELECT 1 FROM artist_matches($1, $2) WHERE identity_id = $3", [artist.name, artist.birth_year, identityId]);
        if (!rowCount) throw new Problem(400, "invalid_request", "The request is not valid", "That page is not a match for this artist");
      }
      await tx.query("UPDATE artists SET identity_id = $2 WHERE id = $1", [id, identityId]);
      await audit(tx, identityId ? "artist.join" : "artist.separate", "artist", id, { from: artist.identity_id, to: identityId });
      return { id };
    });
  }

  create(actor: Actor, input: ArtistInput) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      const id = uuidv7();
      await tx.query("INSERT INTO artists (id, tenant_id, name, birth_year, bio) VALUES ($1, app_tenant(), $2, $3, $4)", [
        id,
        input.name,
        input.birth_year,
        input.bio,
      ]);
      await audit(tx, "artist.create", "artist", id, input);
      return { id, ...input };
    });
  }

  update(actor: Actor, id: string, input: ArtistInput) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.write");
      const { rowCount } = await tx.query("UPDATE artists SET name = $2, birth_year = $3, bio = $4 WHERE id = $1", [
        id,
        input.name,
        input.birth_year,
        input.bio,
      ]);
      if (!rowCount) throw new Problem(404, "not_found", "Not found");
      await audit(tx, "artist.update", "artist", id, input);
      return { id, ...input };
    });
  }
}
