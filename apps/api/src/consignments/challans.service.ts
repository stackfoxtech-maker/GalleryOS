import { Injectable } from "@nestjs/common";
import { hasPermission, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { nextNumber } from "../finance/ledger.js";
import { financialYear } from "../finance/tax.js";
import { defaultHsn, describeWork, type WorkFacts } from "../inventory/describe.js";
import { move, outsidePlace, ownPlace } from "../inventory/movements.service.js";
import { copyRow, LIVE, parseCopy, SOLD, syncAvailability, type Copy } from "../sales/availability.js";

export const TABS = ["out", "in", "closed"] as const;
export type Tab = (typeof TABS)[number];
export const REASONS = {
  inward: ["consignment", "loan", "approval", "other"],
  outward: ["approval", "fair", "consignment", "loan", "return", "other"],
} as const;
export type Direction = keyof typeof REASONS;
export type Reason = (typeof REASONS)[Direction][number];

export interface NewChallan {
  direction: Direction;
  reason: Reason;
  consignment_id: string | null;
  party_name: string;
  party_address: string | null;
  party_gstin: string | null;
  location_id: string;
  issued_on: string;
  due_back_on: string | null;
  their_reference: string | null;
  e_way_bill: string | null;
  transport: string | null;
  note: string | null;
  lines: { artwork_id: string; copy: Copy; value_minor: number | null; condition: string | null }[];
}

interface Candidate extends WorkFacts {
  artwork_id: string;
  inventory_no: string;
  edition_size: number;
  copy: string;
  label: string | null;
  value_minor: number | null;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const RETURNED = "Returned on ";
const MAX_LINES = 500;
/** What the state of the place says a work went out for. */
const MOVE = { inward: { consignment: "intake", loan: "intake", approval: "intake", other: "intake", fair: "intake", return: "intake" }, outward: { approval: "delivery", fair: "fair", consignment: "delivery", loan: "loan_out", return: "return", other: "delivery" } } as const;
const OUTSIDE = { fair: "fair", loan: "borrower", other: "vendor", approval: "client", consignment: "client", return: "client" } as const;
const FACTS = "a.id AS artwork_id, a.inventory_no, a.title, a.year_made, a.medium, a.height_mm, a.width_mm, a.depth_mm, a.edition_size, r.name AS artist";

/** S-CSG-03: works that come in or go out without a sale. shortcut: one line per copy, up to 500 on a challan. */
@Injectable()
export class ChallansService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, tab: Tab) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.challan.read");
      const { rows } = await tx.query(
        `SELECT c.id, c.direction, c.number, c.reason, c.status, c.issued_on::text AS issued_on, c.due_back_on::text AS due_back_on, c.party_name, n.works, n.awaited,
                n.awaited > 0 AND c.due_back_on < (now() AT TIME ZONE 'Asia/Kolkata')::date AS overdue
           FROM challans c CROSS JOIN LATERAL (SELECT count(*)::int AS works, count(*) FILTER (WHERE awaited)::int AS awaited FROM challan_items WHERE challan_id = c.id) n
          WHERE CASE $1 WHEN 'closed' THEN c.status IN ('closed','converted','cancelled') ELSE c.status IN ('open','part_returned') AND c.direction = $1 || 'ward' END
          ORDER BY CASE WHEN $1 <> 'closed' THEN c.due_back_on END NULLS LAST, c.id DESC LIMIT 200`,
        [tab],
      );
      return { challans: rows };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.challan.read");
      const c = (
        await tx.query(
          `SELECT c.*, c.issued_on::text AS issued_on, c.due_back_on::text AS due_back_on, l.name AS place, u.display_name AS created_by, g.reference AS agreement
             FROM challans c JOIN locations l ON l.id = c.location_id JOIN users u ON u.id = c.created_by LEFT JOIN consignments g ON g.id = c.consignment_id WHERE c.id = $1`,
          [id],
        )
      ).rows[0];
      if (!c) throw NOT_FOUND;
      const money = await hasPermission(tx, "inventory.price.read");
      const { rows } = await tx.query(
        `SELECT i.edition_id, e.artwork_id, i.description, i.hsn, i.value_minor, i.condition, i.awaited, i.returned_on::text AS returned_on, i.return_condition, n.number AS invoice
           FROM challan_items i JOIN editions e ON e.id = i.edition_id LEFT JOIN invoices n ON n.id = i.invoice_id WHERE i.challan_id = $1 ORDER BY i.position`,
        [id],
      );
      const { tenant_id: _, party_location_id: __, ...rest } = c;
      return { ...rest, items: money ? rows : rows.map(({ value_minor: ___, ...i }) => i) };
    });
  }

  /** Step one of a new challan: who it is with and which works it could list. */
  prepare(actor: Actor, q: { direction: Direction; consignment_id: string | null; works: string[] }) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.challan.write");
      let party: { name: string; address: string | null } | null = null;
      const works: Candidate[] = [];
      const problems: string[] = [];
      if (q.consignment_id) {
        const g = await this.agreement(tx, q.consignment_id, q.direction);
        party = { name: g.party_name, address: g.party_address };
        const { rows } = await tx.query<Candidate>(
          `SELECT ${FACTS}, n::text AS copy, CASE WHEN a.edition_size > 1 THEN edition_label('numbered', n, a.edition_size) END AS label, coalesce(i.agreed_price_minor, a.retail_price_minor) AS value_minor
             FROM consignment_items i JOIN artworks a ON a.id = i.artwork_id JOIN artists r ON r.id = a.artist_id CROSS JOIN LATERAL generate_series(1, a.edition_size) n
             LEFT JOIN editions e ON e.artwork_id = a.id AND e.kind = 'numbered' AND e.copy_no = n LEFT JOIN current_locations p ON p.edition_id = e.id
            WHERE i.consignment_id = $1 AND i.returned_on IS NULL AND a.status <> 'archived' AND (e.id IS NULL OR NOT ${SOLD})
              AND CASE WHEN $2 THEN p.here IS NOT TRUE AND (e.retired_at IS NULL OR e.retired_reason LIKE '${RETURNED}%') ELSE p.here IS NOT FALSE AND e.retired_at IS NULL END
            ORDER BY a.inventory_no, n LIMIT ${MAX_LINES}`,
          [q.consignment_id, q.direction === "inward"],
        );
        works.push(...rows);
      }
      for (const line of q.works) {
        const found = await this.byNumber(tx, line);
        if (typeof found === "string") problems.push(found);
        else if (!works.some((w) => w.artwork_id === found.artwork_id && w.copy === found.copy)) works.push(found);
      }
      const money = await hasPermission(tx, "inventory.price.read");
      return {
        party,
        problems,
        works: works.map(({ artwork_id, inventory_no, copy, label, value_minor, ...facts }) => ({ artwork_id, inventory_no, copy, description: describeWork(facts, label && `copy ${label}`), value_minor: money ? value_minor : null })),
      };
    });
  }

  create(actor: Actor, c: NewChallan) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.challan.write");
      const inward = c.direction === "inward";
      if (c.consignment_id) await this.agreement(tx, c.consignment_id, c.direction);
      const place = await ownPlace(tx, c.location_id);
      const gallery = (
        await tx.query(
          "SELECT coalesce(t.legal_name, t.name) AS name, (SELECT gstin FROM locations WHERE kind = 'gallery' AND gstin IS NOT NULL ORDER BY id LIMIT 1) AS gstin FROM tenants t WHERE t.id = app_tenant()",
        )
      ).rows[0];
      const gstin = place.gstin ?? gallery.gstin;

      const works = [...new Set(c.lines.map((l) => l.artwork_id))].sort();
      for (const id of works) await tx.query("SELECT 1 FROM artworks WHERE id = $1 FOR UPDATE", [id]);
      const lines = [];
      const problems: string[] = [];
      for (const l of c.lines) {
        const edition = await copyRow(tx, l.artwork_id, l.copy);
        const w = (
          await tx.query(
            `SELECT ${FACTS}, a.category, a.ownership, CASE WHEN a.edition_size > 1 OR e.kind <> 'numbered' THEN edition_label(e.kind, e.copy_no, a.edition_size) END AS label, ${SOLD} AS sold, e.retired_reason,
                    p.location_id, p.name AS place, p.here, EXISTS (SELECT 1 FROM holds h WHERE h.edition_id = e.id AND ${LIVE}) OR EXISTS (SELECT 1 FROM invoice_lines x WHERE x.edition_id = e.id AND x.open_sale) AS promised
               FROM editions e JOIN artworks a ON a.id = e.artwork_id JOIN artists r ON r.id = a.artist_id LEFT JOIN current_locations p ON p.edition_id = e.id WHERE e.id = $1`,
            [edition],
          )
        ).rows[0];
        const name = w.label ? `${w.title}, copy ${w.label}` : w.title;
        if (w.retired_reason && !(inward && w.retired_reason.startsWith(RETURNED))) problems.push(`${name} is retired: ${w.retired_reason}`);
        else if (inward && w.here) problems.push(`${name} is already here, at ${w.place}`);
        else if (!inward && w.here === false) problems.push(`${name} is with ${w.place}`);
        else if (!inward && w.sold && ["approval", "consignment", "return"].includes(c.reason)) problems.push(`${name} is sold`);
        else if (c.reason === "return" && w.ownership === "owned") problems.push(`${name} belongs to the gallery`);
        else if (c.reason === "return" && w.promised) problems.push(`${name} is on hold or on an invoice`);
        lines.push({ ...l, edition, from: w.location_id as string | null, edition_size: w.edition_size as number, description: describeWork(w, w.label && `copy ${w.label}`), hsn: defaultHsn(w.category) });
      }
      if (new Set(lines.map((l) => l.edition)).size !== lines.length) problems.push("A work is on the list twice");
      if (problems.length) throw new Problem(409, "not_possible", "This challan cannot be made", problems.join(". "));
      if (inward && c.consignment_id && !c.note) {
        const waiting = (await this.waiting(tx, c.consignment_id)) - lines.length;
        if (waiting > 0) throw new Problem(422, "count_mismatch", `${lines.length} of ${waiting + lines.length} works on the agreement arrived`, "Write in the note what is missing");
      }

      const id = uuidv7();
      const awaited = inward ? c.reason !== "other" : c.reason !== "return";
      const number = await nextNumber(tx, gstin, financialYear(c.issued_on), inward ? "intake" : "challan");
      const party = await outsidePlace(tx, OUTSIDE[c.reason], c.party_name);
      await tx.query(
        `INSERT INTO challans (id, tenant_id, direction, number, reason, status, issued_on, due_back_on, consignment_id, party_name, party_address, party_gstin, party_location_id,
                               location_id, gallery_name, gallery_address, gstin, their_reference, e_way_bill, transport, note, created_by)
         VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, app_user())`,
        [id, c.direction, number, c.reason, awaited ? "open" : "closed", c.issued_on, c.due_back_on, c.consignment_id, c.party_name, c.party_address, c.party_gstin, party,
         place.id, gallery.name, place.address, gstin, c.their_reference, c.e_way_bill, c.transport, c.note],
      );
      for (const [i, l] of lines.entries()) {
        await tx.query(
          "INSERT INTO challan_items (tenant_id, challan_id, edition_id, position, description, hsn, value_minor, condition, awaited) VALUES (app_tenant(), $1, $2, $3, $4, $5, $6, $7, $8)",
          [id, l.edition, i, l.description, l.hsn, l.value_minor, l.condition, awaited],
        );
        const [from, to] = inward ? [party, place.id] : [l.from ?? place.id, party];
        await move(tx, { edition: l.edition, from, to, reason: MOVE[c.direction][c.reason], day: c.issued_on, challan: id });
      }
      if (inward) await this.arrived(tx, lines.map((l) => l.edition), works);
      if (c.reason === "return") await this.wentBack(tx, lines, works, number, c.issued_on);
      await audit(tx, "challan.create", "challan", id, { number, direction: c.direction, reason: c.reason, party: c.party_name, works: lines.length });
      return { id, number };
    });
  }

  /** Works that were out come back, all or some. */
  receive(actor: Actor, id: string, day: string, locationId: string, items: { edition_id: string; condition: string | null }[]) {
    return this.db.tx(actor, async (tx) => {
      const c = await this.lock(tx, id);
      if (c.direction !== "outward") throw new Problem(409, "not_outward", "These works came in", "Make a return challan to send them back");
      if (day < c.issued_on) throw new Problem(400, "invalid_request", "The request is not valid", "The works came back before they left");
      const place = await ownPlace(tx, locationId);
      for (const i of items) {
        const { rowCount } = await tx.query(
          "UPDATE challan_items SET awaited = false, returned_on = $3, return_condition = $4 WHERE challan_id = $1 AND edition_id = $2 AND awaited",
          [id, i.edition_id, day, i.condition],
        );
        if (!rowCount) throw new Problem(409, "not_awaited", "One of these works is not awaited any more", "Reload the page");
        await move(tx, { edition: i.edition_id, from: c.party_location_id, to: place.id, reason: "return", day, challan: id });
      }
      await audit(tx, "challan.receive", "challan", id, { works: items.length, to: place.name, day });
      return { id };
    });
  }

  setTransport(actor: Actor, id: string, eWayBill: string | null, transport: string | null) {
    return this.db.tx(actor, async (tx) => {
      const c = await this.lock(tx, id);
      if (c.status === "cancelled") throw new Problem(409, "cancelled", "This challan is cancelled");
      await tx.query("UPDATE challans SET e_way_bill = $2, transport = $3 WHERE id = $1", [id, eWayBill, transport]);
      await audit(tx, "challan.update", "challan", id, { e_way_bill: eWayBill, transport });
      return { id };
    });
  }

  /** Made by mistake: the number stays used, and the works are back where they were. */
  cancel(actor: Actor, id: string, reason: string) {
    return this.db.tx(actor, async (tx) => {
      const c = await this.lock(tx, id);
      const moved = await tx.query("SELECT 1 FROM challan_items i JOIN current_locations p ON p.edition_id = i.edition_id WHERE i.challan_id = $1 AND p.challan_id IS DISTINCT FROM i.challan_id", [id]);
      if (c.status !== "open" || moved.rowCount) throw new Problem(409, "not_cancellable", "This challan can no longer be cancelled", "Its works have moved on, were sold, or went back for good");
      await tx.query("UPDATE challans SET status = 'cancelled' WHERE id = $1", [id]);
      await tx.query("UPDATE challan_items SET awaited = false WHERE challan_id = $1", [id]);
      const { rows } = await tx.query("SELECT edition_id, from_location_id, to_location_id FROM movements WHERE challan_id = $1", [id]);
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();
      for (const m of rows) await move(tx, { edition: m.edition_id, from: m.to_location_id, to: m.from_location_id, reason: "correction", day, challan: id, note: `${c.number} cancelled` });
      await audit(tx, "challan.cancel", "challan", id, { reason });
      return { id };
    });
  }

  // --- helpers -----------------------------------------------------------------------------------------------

  private async lock(tx: Tx, id: string) {
    await requirePermission(tx, "consignment.challan.write");
    const c = (await tx.query("SELECT *, issued_on::text AS issued_on FROM challans WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!c) throw NOT_FOUND;
    return c;
  }

  private async agreement(tx: Tx, id: string, direction: Direction) {
    const g = (await tx.query("SELECT party_name, party_address, status FROM consignments WHERE id = $1", [id])).rows[0];
    if (!g) throw NOT_FOUND;
    if (g.status !== "signed" && !(direction === "outward" && g.status === "ended")) throw new Problem(409, "not_signed", "This agreement is not in force");
    return g;
  }

  /** How many copies on an agreement have not arrived. */
  private async waiting(tx: Tx, consignmentId: string): Promise<number> {
    const { rows } = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM consignment_items i JOIN artworks a ON a.id = i.artwork_id CROSS JOIN LATERAL generate_series(1, a.edition_size) n
         LEFT JOIN editions e ON e.artwork_id = a.id AND e.kind = 'numbered' AND e.copy_no = n LEFT JOIN current_locations p ON p.edition_id = e.id
        WHERE i.consignment_id = $1 AND i.returned_on IS NULL AND p.here IS NOT TRUE AND a.status <> 'archived' AND (e.id IS NULL OR NOT ${SOLD} AND (e.retired_at IS NULL OR e.retired_reason LIKE '${RETURNED}%'))`,
      [consignmentId],
    );
    return rows[0]!.n;
  }

  /** "GOS-0002" for a unique work, "GOS-0002 3" or "GOS-0002 ap-1" for a copy; or what is wrong with the line. */
  private async byNumber(tx: Tx, line: string): Promise<Candidate | string> {
    const [, short, copyText] = /^(.*\S)\s+(?:copy\s+)?((?:(?:ap|hc)-)?\d{1,6})$/i.exec(line) ?? [];
    const { rows } = await tx.query<Candidate>(
      `SELECT ${FACTS}, a.retail_price_minor AS value_minor FROM artworks a JOIN artists r ON r.id = a.artist_id WHERE upper(a.inventory_no) IN (upper($1), upper($2)) AND a.status <> 'archived' ORDER BY upper(a.inventory_no) = upper($1) DESC LIMIT 1`,
      [line, short ?? line],
    );
    const w = rows[0];
    if (!w) return `There is no work with number ${line}`;
    const named = w.inventory_no.toUpperCase() !== line.toUpperCase() ? copyText : undefined;
    if (!named && w.edition_size > 1) return `Say which copy of ${w.title}, like ${w.inventory_no} 3 or ${w.inventory_no} ap-1`;
    const copy = parseCopy("copy", named ?? "1");
    if (copy.kind === "numbered" && copy.no > w.edition_size) return `${w.title} has ${w.edition_size} copies`;
    const label = w.edition_size > 1 || copy.kind !== "numbered" ? (copy.kind === "numbered" ? `${copy.no}/${w.edition_size}` : `${copy.kind.toUpperCase()} ${copy.no}`) : null;
    return { ...w, copy: copy.kind === "numbered" ? String(copy.no) : `${copy.kind}-${copy.no}`, label };
  }

  /** A work that once went back can be offered again: at once when an agreement covers it, else after someone sets its availability. */
  private async arrived(tx: Tx, editions: string[], works: string[]) {
    const { rows } = await tx.query<{ artwork_id: string }>(`UPDATE editions SET retired_at = NULL, retired_reason = NULL WHERE id = ANY ($1::uuid[]) AND retired_reason LIKE '${RETURNED}%' RETURNING artwork_id`, [editions]);
    // An edition whose other copies are all sold has something to sell again.
    await tx.query("UPDATE artworks SET status = 'available' WHERE id = ANY ($1::uuid[]) AND status = 'sold'", [rows.map((r) => r.artwork_id)]);
    await tx.query(
      `UPDATE artworks SET status = CASE WHEN active_agreement(id) IS NULL THEN 'draft' ELSE 'available' END, version = version + 1, updated_at = now() WHERE id = ANY ($1::uuid[]) AND status = 'returned'`,
      [works],
    );
    for (const work of works) await syncAvailability(tx, work);
  }

  /** Back to the owner for good. Copies of an edition are retired one by one; the work is returned once none is left. */
  private async wentBack(tx: Tx, lines: { edition: string; edition_size: number }[], works: string[], number: string, day: string) {
    await tx.query("UPDATE challan_items i SET awaited = false, returned_on = $2 FROM challans c WHERE c.id = i.challan_id AND c.direction = 'inward' AND i.awaited AND i.edition_id = ANY ($1::uuid[])", [lines.map((l) => l.edition), day]);
    await tx.query("UPDATE editions SET retired_at = now(), retired_reason = $2 WHERE id = ANY ($1::uuid[])", [lines.filter((l) => l.edition_size > 1).map((l) => l.edition), `${RETURNED}${number}`]);
    for (const work of works) await syncAvailability(tx, work);
    const { rows } = await tx.query<{ id: string }>(
      `SELECT a.id FROM artworks a WHERE a.id = ANY ($1::uuid[]) AND (a.edition_size = 1 AND EXISTS (SELECT 1 FROM editions e WHERE e.artwork_id = a.id AND e.kind = 'numbered' AND e.id = ANY ($2::uuid[]))
          OR a.edition_size > 1 AND a.edition_size = (SELECT count(*) FROM editions e WHERE e.artwork_id = a.id AND e.kind = 'numbered' AND (e.retired_at IS NOT NULL OR ${SOLD})))`,
      [works, lines.map((l) => l.edition)],
    );
    const gone = rows.map((r) => r.id);
    await tx.query("UPDATE consignment_items i SET returned_on = $2 FROM consignments c WHERE c.id = i.consignment_id AND c.status IN ('signed','ended') AND i.returned_on IS NULL AND i.artwork_id = ANY ($1::uuid[])", [gone, day]);
    await tx.query("UPDATE artworks SET status = 'returned', version = version + 1, updated_at = now() WHERE id = ANY ($1::uuid[])", [gone]);
  }
}
