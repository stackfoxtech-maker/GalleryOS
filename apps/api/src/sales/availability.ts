import { invalid, Problem } from "../common/problem.js";
import type { Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";

/** A hold (`h`) counts from the moment it is placed until it ends or is released, even before the expiry job closes it. */
export const LIVE = "h.released_at IS NULL AND upper(h.period) > now()";

/** A copy (`e`) is sold while it is on an issued invoice that has not been credited. */
export const SOLD = `EXISTS (SELECT 1 FROM invoice_lines sl JOIN invoices si ON si.id = sl.invoice_id
   WHERE sl.edition_id = e.id AND sl.open_sale AND si.status <> 'draft')`;

export const COPY_KINDS = ["numbered", "ap", "hc"] as const;
export interface Copy {
  kind: (typeof COPY_KINDS)[number];
  no: number;
}

/** "3" is numbered copy 3, "ap-1" the first artist's proof, "hc-2" the second hors commerce. */
export function parseCopy(field: string, value: unknown): Copy {
  const found = typeof value === "string" && /^(?:(ap|hc)-)?([1-9][0-9]{0,5})$/i.exec(value);
  if (!found) invalid(`${field} must be a copy number, or ap-1, hc-1 ...`);
  return { kind: (found[1]?.toLowerCase() as "ap" | "hc" | undefined) ?? "numbered", no: Number(found[2]) };
}

/**
 * Keeps the work's availability in step with its numbered copies: available when one is free, on hold when the rest
 * are held, sold when none is left. Proofs do not count. Statuses set by hand (not for sale ...) are left alone. The
 * version moves on, so an edit form opened before the change is refused instead of undoing it. Lock the work first.
 */
export async function syncAvailability(tx: Tx, artworkId: string): Promise<void> {
  await tx.query(
    `UPDATE artworks a SET status = s.status, version = a.version + 1, updated_at = now()
       FROM (SELECT w.id, CASE WHEN count(*) FILTER (WHERE c.sold OR c.held OR c.retired) < w.edition_size THEN 'available'
                               WHEN bool_or(c.held AND NOT c.sold) THEN 'on_hold' WHEN bool_or(c.sold) THEN 'sold' ELSE 'not_for_sale' END AS status
               FROM artworks w LEFT JOIN LATERAL (
                    SELECT ${SOLD} AS sold, EXISTS (SELECT 1 FROM holds h WHERE h.edition_id = e.id AND ${LIVE}) AS held, e.retired_at IS NOT NULL AS retired
                      FROM editions e WHERE e.artwork_id = w.id AND e.kind = 'numbered') c ON true
              WHERE w.id = $1 GROUP BY w.id) s
      WHERE a.id = s.id AND a.status <> s.status AND (a.status IN ('available','on_hold') OR (a.status = 'reserved' AND s.status = 'sold'))`,
    [artworkId],
  );
}

/** The id of a copy, whose row is made the first time it is needed. Proofs have to be added first. */
export async function copyRow(tx: Tx, artworkId: string, copy: Copy): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    copy.kind === "numbered"
      ? `INSERT INTO editions (id, tenant_id, artwork_id, kind, copy_no) SELECT $4, app_tenant(), id, $2, $3::int FROM artworks WHERE id = $1 AND $3::int <= edition_size
         ON CONFLICT (artwork_id, kind, copy_no) DO UPDATE SET copy_no = EXCLUDED.copy_no RETURNING id`
      : "SELECT id FROM editions WHERE artwork_id = $1 AND kind = $2 AND copy_no = $3 AND $4::uuid IS NOT NULL",
    [artworkId, copy.kind, copy.no, uuidv7()],
  );
  if (!rows[0]) throw new Problem(404, "no_such_copy", "This work has no such copy");
  return rows[0].id;
}

interface Taken extends Copy {
  /** When its hold ends. */
  ends: Date | null;
  mine: boolean;
  /** The invoice it is on, or whose draft. */
  invoiced: string | null;
  sold: boolean;
  retired: boolean;
}

/** Every copy that is held, on an invoice (drafts too) or retired; the one that frees up first comes first. */
export async function takenCopies(tx: Tx, artworkId: string, contactId: string): Promise<Taken[]> {
  const { rows } = await tx.query<Taken>(
    `SELECT e.kind, e.copy_no AS no, max(upper(h.period)) - interval '1 second' AS ends, coalesce(bool_or(h.contact_id = $2), false) AS mine,
            max(coalesce(i.number, 'a draft for ' || i.buyer_name)) AS invoiced, coalesce(bool_or(i.status <> 'draft'), false) AS sold, e.retired_at IS NOT NULL AS retired
       FROM editions e LEFT JOIN holds h ON h.edition_id = e.id AND ${LIVE}
       LEFT JOIN invoice_lines l ON l.edition_id = e.id AND l.open_sale LEFT JOIN invoices i ON i.id = l.invoice_id
      WHERE e.artwork_id = $1 AND (h.id IS NOT NULL OR l.id IS NOT NULL OR e.retired_at IS NOT NULL) GROUP BY e.id ORDER BY ends NULLS LAST`,
    [artworkId, contactId],
  );
  return rows;
}

/** The first numbered copy that nothing in `taken` uses, or null. */
export function freeCopy(taken: Copy[], editionSize: number): Copy | null {
  const used = new Set(taken.filter((t) => t.kind === "numbered").map((t) => t.no));
  let no = 1;
  while (used.has(no)) no++;
  return no > editionSize ? null : { kind: "numbered", no };
}
