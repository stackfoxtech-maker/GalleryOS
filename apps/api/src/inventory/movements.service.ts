import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { attempt } from "../db/attempt.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { today } from "../finance/tax.js";
import { copyRow, SOLD, type Copy } from "../sales/availability.js";

/** Moves inside the gallery's own places; anything that leaves goes by challan or is a delivery. */
export const MOVES = ["display", "storage", "photography", "framing", "conservation", "correction"] as const;
const NOT_FOUND = new Problem(404, "not_found", "Not found");

export interface Place {
  location_id: string;
  name: string;
  here: boolean;
  completed_at: Date;
  challan_id: string | null;
}

export async function placeOf(tx: Tx, editionId: string): Promise<Place | undefined> {
  return (await tx.query<Place>("SELECT location_id, name, here, completed_at, challan_id FROM current_locations WHERE edition_id = $1", [editionId])).rows[0];
}

/** Writes one move. A past day counts as its noon; nothing can be slipped in before a later move. */
export async function move(tx: Tx, m: { edition: string; from: string | null; to: string; reason: string; day: string; challan?: string; note?: string | null }): Promise<void> {
  const { rowCount } = await tx.query(
    `INSERT INTO movements (id, tenant_id, edition_id, from_location_id, to_location_id, reason, completed_at, handled_by, challan_id, note)
     SELECT $1, app_tenant(), $2, $3, $4, $5, t.at, app_user(), $8, $9 FROM (SELECT CASE WHEN $6::date = $7::date THEN now() ELSE ($6::date + interval '12 hours') AT TIME ZONE 'Asia/Kolkata' END AS at) t
      WHERE NOT EXISTS (SELECT 1 FROM movements WHERE edition_id = $2 AND completed_at > t.at)`,
    [uuidv7(), m.edition, m.from, m.to, m.reason, m.day, today(), m.challan ?? null, m.note ?? null],
  );
  if (!rowCount) throw new Problem(409, "later_move", "A later move is already recorded for one of these works", "Choose a later day");
}

/** The place that stands for a client, fair or workshop, made the first time something goes there. */
export async function outsidePlace(tx: Tx, kind: "client" | "fair" | "borrower" | "vendor", name: string): Promise<string> {
  const found = (await tx.query<{ id: string }>("SELECT id FROM locations WHERE kind = $1 AND lower(name) = lower($2) ORDER BY id LIMIT 1", [kind, name])).rows[0];
  if (found) return found.id;
  const id = uuidv7();
  await tx.query("INSERT INTO locations (id, tenant_id, name, kind) VALUES ($1, app_tenant(), $2, $3)", [id, name, kind]);
  return id;
}

export async function ownPlace(tx: Tx, id: string) {
  const place = (await tx.query<{ id: string; name: string; address: string | null; gstin: string | null }>("SELECT id, name, address, gstin FROM locations WHERE id = $1 AND kind IN ('gallery','storage')", [id])).rows[0];
  if (!place) throw new Problem(400, "invalid_request", "The request is not valid", "location_id is not one of the gallery's places");
  return place;
}

/** INV-004: where each copy is, and how it got there. shortcut: lists the first 500 copies and the last 100 moves. */
@Injectable()
export class MovementsService {
  constructor(private readonly db: Db) {}

  get(actor: Actor, artworkId: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const work = (await tx.query("SELECT id, title, inventory_no, edition_size FROM artworks WHERE id = $1", [artworkId])).rows[0];
      if (!work) throw NOT_FOUND;
      const { rows: copies } = await tx.query(
        `SELECT c.kind, c.no, edition_label(c.kind, c.no, $2) AS label, p.name AS place, p.here, p.completed_at AS since, p.challan_id, e.id IS NOT NULL AND ${SOLD} AS sold, e.retired_at IS NOT NULL AS retired,
                (SELECT i.buyer_name FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE l.edition_id = e.id AND l.open_sale AND i.status <> 'draft' LIMIT 1) AS buyer
           FROM (SELECT 'numbered' AS kind, n AS no FROM generate_series(1, least($2::int, 500)) n
                 UNION ALL SELECT kind, copy_no FROM editions WHERE artwork_id = $1 AND kind <> 'numbered') c
           LEFT JOIN editions e ON e.artwork_id = $1 AND e.kind = c.kind AND e.copy_no = c.no LEFT JOIN current_locations p ON p.edition_id = e.id
          ORDER BY array_position(ARRAY['numbered','ap','hc'], c.kind), c.no`,
        [artworkId, work.edition_size],
      );
      const { rows: moves } = await tx.query(
        `SELECT m.id, edition_label(e.kind, e.copy_no, $2) AS label, f.name AS "from", t.name AS "to", m.reason, m.completed_at, u.display_name AS by, m.note, c.id AS challan_id, c.number AS challan
           FROM movements m JOIN editions e ON e.id = m.edition_id JOIN locations t ON t.id = m.to_location_id LEFT JOIN locations f ON f.id = m.from_location_id
           LEFT JOIN users u ON u.id = m.handled_by LEFT JOIN challans c ON c.id = m.challan_id
          WHERE e.artwork_id = $1 ORDER BY m.completed_at DESC, m.id DESC LIMIT 100`,
        [artworkId, work.edition_size],
      );
      return { ...work, copies, moves };
    });
  }

  move(actor: Actor, artworkId: string, copy: Copy, to: string, reason: (typeof MOVES)[number], day: string, note: string | null) {
    return this.db.tx(actor, async (tx) => {
      const { edition, place } = await this.start(tx, artworkId, copy);
      const target = await ownPlace(tx, to);
      if (place?.location_id === to) throw new Problem(409, "already_there", `It is already at ${target.name}`);
      if (place && !place.here && place.challan_id) throw new Problem(409, "on_challan", `It is with ${place.name} on a challan`, "Record its return there");
      await move(tx, { edition, from: place?.location_id ?? null, to, reason, day, note });
      await audit(tx, "movement.record", "artwork", artworkId, { copy, from: place?.name ?? null, to: target.name, reason, day });
      return { moved: true };
    });
  }

  /**
   * Several works at once: every copy that is in one of the gallery's places. A work that is somewhere else, or whose
   * copies have no place yet, stays as it is and says why.
   */
  moveSeveral(actor: Actor, ids: string[], to: string, reason: (typeof MOVES)[number], day: string, note: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.location.write");
      const target = await ownPlace(tx, to);
      const results: { id: string; title: string; error: string | null }[] = [];
      for (const id of [...ids].sort()) {
        const work = (await tx.query<{ title: string; edition_size: number }>("SELECT title, edition_size FROM artworks WHERE id = $1 FOR UPDATE", [id])).rows[0];
        if (!work) throw NOT_FOUND;
        const error = await attempt(tx, async () => {
          const only = work.edition_size === 1 ? await copyRow(tx, id, { kind: "numbered", no: 1 }) : null;
          const { rows } = await tx.query<Place & { id: string }>("SELECT e.id, p.location_id, p.name, p.here FROM editions e LEFT JOIN current_locations p ON p.edition_id = e.id WHERE e.artwork_id = $1 AND (p.edition_id IS NOT NULL OR e.id = $2) ORDER BY e.id", [id, only]);
          if (!rows.length) throw new Problem(409, "no_place", "Its copies have no place yet", "Record the first place on the work's own page");
          const here = rows.filter((c) => c.here || !c.location_id);
          if (!here.length) throw new Problem(409, "not_here", `It is with ${rows[0]!.name}`);
          const moving = here.filter((c) => c.location_id !== to);
          if (!moving.length) throw new Problem(409, "already_there", `It is already at ${target.name}`);
          for (const c of moving) await move(tx, { edition: c.id, from: c.location_id ?? null, to, reason, day, note });
          await audit(tx, "movement.record", "artwork", id, { copies: moving.length, from: [...new Set(moving.map((c) => c.name))].join(", ") || null, to: target.name, reason, day });
        });
        results.push({ id, title: work.title, error });
      }
      return { results, place: target.name };
    });
  }

  /** A sold copy goes to its buyer: the invoice is its paper, so it needs no challan. */
  deliver(actor: Actor, artworkId: string, copy: Copy, name: string, day: string, note: string | null) {
    return this.db.tx(actor, async (tx) => {
      const { edition, place } = await this.start(tx, artworkId, copy);
      if (place && !place.here) throw new Problem(409, "not_here", `It is with ${place.name} already`);
      if (!(await tx.query(`SELECT 1 FROM editions e WHERE e.id = $1 AND ${SOLD}`, [edition])).rowCount) {
        throw new Problem(409, "not_sold", "This work is not sold", "Make a delivery challan to send it out before a sale");
      }
      await move(tx, { edition, from: place?.location_id ?? null, to: await outsidePlace(tx, "client", name), reason: "delivery", day, note });
      await audit(tx, "movement.deliver", "artwork", artworkId, { copy, to: name, day });
      return { delivered: true };
    });
  }

  private async start(tx: Tx, artworkId: string, copy: Copy) {
    await requirePermission(tx, "inventory.location.write");
    if (!(await tx.query("SELECT 1 FROM artworks WHERE id = $1 FOR UPDATE", [artworkId])).rowCount) throw NOT_FOUND;
    const edition = await copyRow(tx, artworkId, copy);
    return { edition, place: await placeOf(tx, edition) };
  }
}
