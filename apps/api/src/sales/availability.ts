import type { Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";

/** A hold (`h`) counts from the moment it is placed until it ends or is released, even before the expiry job closes it. */
export const LIVE = "h.released_at IS NULL AND upper(h.period) > now()";

/** A copy (`e`) is sold while it is on an issued invoice that has not been credited. */
export const SOLD = `EXISTS (SELECT 1 FROM invoice_lines sl JOIN invoices si ON si.id = sl.invoice_id
   WHERE sl.edition_id = e.id AND sl.open_sale AND si.status <> 'draft')`;

/**
 * Keeps the work's availability in step with its holds and invoices: sold when every copy is sold, on hold when
 * the rest are held, available when one is free. Statuses set by hand (not for sale ...) are left alone. The
 * version moves on, so an edit form opened before the change is refused instead of undoing it. Lock the work first.
 */
export async function syncAvailability(tx: Tx, artworkId: string): Promise<void> {
  await tx.query(
    `UPDATE artworks a SET status = s.status, version = a.version + 1, updated_at = now()
       FROM (SELECT w.id, CASE WHEN count(*) FILTER (WHERE c.sold) >= w.edition_size THEN 'sold'
                               WHEN count(*) FILTER (WHERE c.sold OR c.held) >= w.edition_size THEN 'on_hold' ELSE 'available' END AS status
               FROM artworks w LEFT JOIN LATERAL (
                    SELECT ${SOLD} AS sold, EXISTS (SELECT 1 FROM holds h WHERE h.edition_id = e.id AND ${LIVE}) AS held
                      FROM editions e WHERE e.artwork_id = w.id) c ON true
              WHERE w.id = $1 GROUP BY w.id) s
      WHERE a.id = s.id AND a.status <> s.status AND (a.status IN ('available','on_hold') OR (a.status = 'reserved' AND s.status = 'sold'))`,
    [artworkId],
  );
}

/** The id of copy `copyNo`, whose row is made the first time it is needed. */
export async function copyRow(tx: Tx, artworkId: string, copyNo: number): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO editions (id, tenant_id, artwork_id, copy_no) VALUES ($1, app_tenant(), $2, $3)
     ON CONFLICT (artwork_id, copy_no) DO UPDATE SET copy_no = EXCLUDED.copy_no RETURNING id`,
    [uuidv7(), artworkId, copyNo],
  );
  return rows[0]!.id;
}
