import type { Tx } from "../db/db.service.js";

/** A hold counts from the moment it is placed until it ends or is released, even before the expiry job closes it. */
export const LIVE = "h.released_at IS NULL AND upper(h.period) > now()";

/**
 * Keeps the work's availability in step with its holds: on hold when every copy is held, available again when
 * one is free. Other statuses (sold, reserved ...) are left alone. The version moves on, so an edit form opened
 * before the change is refused instead of undoing it. Lock the work first.
 */
export async function syncHoldStatus(tx: Tx, artworkId: string): Promise<void> {
  await tx.query(
    `UPDATE artworks a SET status = s.status, version = a.version + 1, updated_at = now()
       FROM (SELECT w.id, CASE WHEN count(h.id) >= w.edition_size THEN 'on_hold' ELSE 'available' END AS status
               FROM artworks w LEFT JOIN editions e ON e.artwork_id = w.id LEFT JOIN holds h ON h.edition_id = e.id AND ${LIVE}
              WHERE w.id = $1 GROUP BY w.id) s
      WHERE a.id = s.id AND a.status IN ('available','on_hold') AND a.status <> s.status`,
    [artworkId],
  );
}
