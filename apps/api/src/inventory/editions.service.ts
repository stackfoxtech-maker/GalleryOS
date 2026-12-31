import { Injectable } from "@nestjs/common";
import { hasPermission, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { copyRow, LIVE, SOLD, syncAvailability, type Copy } from "../sales/availability.js";

const NOT_FOUND = new Problem(404, "not_found", "Not found");

/** S-INV-05: each numbered copy and proof. shortcut: lists the first 500 copies of a work. */
@Injectable()
export class EditionsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, artworkId: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const work = (await tx.query("SELECT id, title, inventory_no, edition_size, status, retail_price_minor, currency FROM artworks WHERE id = $1", [artworkId])).rows[0];
      if (!work) throw NOT_FOUND;
      const price = await hasPermission(tx, "inventory.price.read");
      const { rows } = await tx.query(
        `SELECT c.kind, c.no, edition_label(c.kind, c.no, $2) AS label, e.price_minor, e.retired_reason,
                CASE WHEN e.retired_at IS NOT NULL THEN 'retired' WHEN e.id IS NOT NULL AND ${SOLD} THEN 'sold'
                     WHEN EXISTS (SELECT 1 FROM holds h WHERE h.edition_id = e.id AND ${LIVE}) THEN 'on_hold' ELSE 'available' END AS status
           FROM (SELECT 'numbered' AS kind, n AS no FROM generate_series(1, least($2::int, 500)) n
                 UNION ALL SELECT kind, copy_no FROM editions WHERE artwork_id = $1 AND kind <> 'numbered') c
           LEFT JOIN editions e ON e.artwork_id = $1 AND e.kind = c.kind AND e.copy_no = c.no
          ORDER BY array_position(ARRAY['numbered','ap','hc'], c.kind), c.no`,
        [artworkId, work.edition_size],
      );
      const hide = <T extends Record<string, unknown>>(row: T, key: string) => (price ? row : { ...row, [key]: undefined });
      return { ...hide(work, "retail_price_minor"), copies: rows.map((r) => hide(r, "price_minor")) };
    });
  }

  addProofs(actor: Actor, artworkId: string, kind: "ap" | "hc", count: number) {
    return this.db.tx(actor, async (tx) => {
      await this.lock(tx, artworkId);
      const { rowCount } = await tx.query(
        `INSERT INTO editions (id, tenant_id, artwork_id, kind, copy_no)
         SELECT id, app_tenant(), $2, $3, (SELECT coalesce(max(copy_no), 0) FROM editions WHERE artwork_id = $2 AND kind = $3) + n FROM unnest($1::uuid[]) WITH ORDINALITY AS x(id, n)`,
        [Array.from({ length: count }, () => uuidv7()), artworkId, kind],
      );
      await audit(tx, "edition.add", "artwork", artworkId, { kind, count });
      return { added: rowCount };
    });
  }

  /** null: the work's own price again. */
  setPrice(actor: Actor, artworkId: string, copy: Copy, price: number | null) {
    return this.db.tx(actor, async (tx) => {
      await this.lock(tx, artworkId);
      await requirePermission(tx, "inventory.price.write");
      const id = await copyRow(tx, artworkId, copy);
      await tx.query("UPDATE editions SET price_minor = $2 WHERE id = $1", [id, price]);
      await audit(tx, "edition.price", "edition", id, { price_minor: price });
      return { id };
    });
  }

  /** With a reason: destroyed, lost, never printed. null brings it back. */
  retire(actor: Actor, artworkId: string, copy: Copy, reason: string | null) {
    return this.db.tx(actor, async (tx) => {
      const size = await this.lock(tx, artworkId);
      if (reason && size === 1 && copy.kind === "numbered") throw new Problem(409, "only_copy", "This work has only one copy", "Archive the work instead");
      const id = await copyRow(tx, artworkId, copy);
      const busy = await tx.query(
        `SELECT 1 FROM editions e WHERE e.id = $1 AND (EXISTS (SELECT 1 FROM invoice_lines l WHERE l.edition_id = e.id AND l.open_sale)
            OR EXISTS (SELECT 1 FROM holds h WHERE h.edition_id = e.id AND ${LIVE}))`,
        [id],
      );
      if (reason && busy.rowCount) throw new Problem(409, "in_use", "This copy is on hold or on an invoice");
      await tx.query("UPDATE editions SET retired_reason = $2, retired_at = CASE WHEN $2::text IS NULL THEN NULL ELSE coalesce(retired_at, now()) END WHERE id = $1", [id, reason]);
      await syncAvailability(tx, artworkId);
      await audit(tx, reason ? "edition.retire" : "edition.restore", "edition", id, { reason });
      return { id };
    });
  }

  private async lock(tx: Tx, artworkId: string): Promise<number> {
    await requirePermission(tx, "inventory.work.write");
    const { rows } = await tx.query<{ edition_size: number }>("SELECT edition_size FROM artworks WHERE id = $1 AND status <> 'archived' FOR UPDATE", [artworkId]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0].edition_size;
  }
}
