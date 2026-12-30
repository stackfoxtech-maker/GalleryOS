import { Injectable, Logger } from "@nestjs/common";
import { ownOnly, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { LIVE, syncHoldStatus } from "./hold-status.js";

export interface NewHold {
  artworkId: string;
  contactId: string;
  until: string; // YYYY-MM-DD, the last day of the hold
  note: string | null;
  skipWaitlist: boolean;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
/** The end of a chosen day in India. shortcut: galleries have no time zone yet. */
const END_OF_DAY = (param: string) => `((${param}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`;
const DAY = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

async function lockWork(tx: Tx, id: string) {
  const { rows } = await tx.query<{ id: string; status: string; edition_size: number }>(
    "SELECT id, status, edition_size FROM artworks WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!rows[0]) throw NOT_FOUND;
  return rows[0];
}

async function checkContact(tx: Tx, id: string) {
  const own = await ownOnly(tx, "crm.contact.read");
  const { rowCount } = await tx.query(`SELECT 1 FROM contacts c WHERE c.id = $1 AND c.merged_into IS NULL AND ${VISIBLE("$2")}`, [id, own]);
  if (!rowCount) throw new Problem(400, "invalid_request", "The request is not valid", "contact_id is not one of your contacts");
}

/**
 * S-SAL-01 holds and the waitlist. Every change locks the work first, so two people holding the last copy go one
 * after the other and the second is told; the database constraint backs that up (§24.7, AC-01).
 * shortcut: offers and counter-offers, converting a hold to an invoice, and limits per person come with sales;
 * lists show 100 at a time.
 */
@Injectable()
export class HoldsService {
  private readonly log = new Logger(HoldsService.name);

  constructor(private readonly db: Db) {}

  list(actor: Actor, filter: { past: boolean; artworkId: string | null }) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.hold.write");
      const own = await ownOnly(tx, "crm.contact.read");
      // Everyone in sales sees that a work is held; another advisor's collector is not named.
      const contact = `CASE WHEN ${VISIBLE("$1")} THEN jsonb_build_object('id', c.id, 'name', c.full_name) END AS contact`;
      const holds = await tx.query(
        `SELECT h.id, e.copy_no, a.edition_size, upper(h.period) - interval '1 second' AS until, h.note, h.created_at,
                h.released_at, h.release_reason, u.display_name AS owner, ${contact},
                jsonb_build_object('id', a.id, 'title', a.title, 'inventory_no', a.inventory_no) AS artwork
           FROM holds h JOIN editions e ON e.id = h.edition_id JOIN artworks a ON a.id = e.artwork_id
           JOIN contacts c ON c.id = h.contact_id JOIN users u ON u.id = h.owner_id
          WHERE ($2::uuid IS NULL OR a.id = $2) AND (${LIVE}) = NOT $3
          ORDER BY CASE WHEN $3 THEN NULL ELSE upper(h.period) END, h.released_at DESC NULLS FIRST, h.id LIMIT 100`,
        [own, filter.artworkId, filter.past],
      );
      const waitlist = filter.artworkId
        ? (
            await tx.query(
              `SELECT w.id, w.created_at, ${contact} FROM waitlist w JOIN contacts c ON c.id = w.contact_id
                WHERE w.artwork_id = $2 ORDER BY w.id`,
              [own, filter.artworkId],
            )
          ).rows
        : undefined;
      return { holds: holds.rows, waitlist };
    });
  }

  place(actor: Actor, input: NewHold) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.hold.write");
      const work = await lockWork(tx, input.artworkId);
      await checkContact(tx, input.contactId);
      if (work.status !== "available" && work.status !== "on_hold") {
        throw new Problem(409, "not_available", "This work cannot be held", `It is ${work.status.replace(/_/g, " ")}, not available`);
      }
      const held = await tx.query<{ copy_no: number; ends: Date }>(
        `SELECT e.copy_no, upper(h.period) - interval '1 second' AS ends FROM holds h JOIN editions e ON e.id = h.edition_id
          WHERE e.artwork_id = $1 AND ${LIVE} ORDER BY ends`,
        [work.id],
      );
      const taken = new Set(held.rows.map((r) => r.copy_no));
      let copy = 1;
      while (taken.has(copy)) copy++;
      if (copy > work.edition_size) {
        const what = work.edition_size > 1 ? "Every copy is held" : "It is held";
        throw new Problem(409, "edition_unavailable", "This work is already on hold", `${what} until ${DAY.format(held.rows[0]!.ends)}. You can add them to the waitlist`);
      }
      const first = (await tx.query<{ contact_id: string }>("SELECT contact_id FROM waitlist WHERE artwork_id = $1 ORDER BY id LIMIT 1", [work.id])).rows[0];
      if (first && first.contact_id !== input.contactId && !input.skipWaitlist) {
        throw new Problem(409, "waitlist_first", "Someone else is first on the waitlist", "Hold it for them, or choose to skip the waitlist");
      }

      const edition = await tx.query<{ id: string }>(
        `INSERT INTO editions (id, tenant_id, artwork_id, copy_no) VALUES ($1, app_tenant(), $2, $3)
         ON CONFLICT (artwork_id, copy_no) DO UPDATE SET copy_no = EXCLUDED.copy_no RETURNING id`,
        [uuidv7(), work.id, copy],
      );
      const id = uuidv7();
      await tx.query(
        `INSERT INTO holds (id, tenant_id, edition_id, contact_id, owner_id, period, note)
         VALUES ($1, app_tenant(), $2, $3, app_user(), tstzrange(now(), ${END_OF_DAY("$4")}), $5)`,
        [id, edition.rows[0]!.id, input.contactId, input.until, input.note],
      );
      await tx.query("DELETE FROM waitlist WHERE artwork_id = $1 AND contact_id = $2", [work.id, input.contactId]);
      await syncHoldStatus(tx, work.id);
      await audit(tx, "hold.create", "hold", id, input);
      return { id, copy_no: copy };
    });
  }

  extend(actor: Actor, id: string, until: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.hold.write");
      await this.lockHold(tx, id);
      const { rowCount } = await tx.query(
        `UPDATE holds h SET period = tstzrange(lower(h.period), ${END_OF_DAY("$2")}), expiring_notified_at = NULL
          WHERE h.id = $1 AND ${LIVE} AND ${END_OF_DAY("$2")} > upper(h.period)`,
        [id, until],
      );
      if (!rowCount) throw new Problem(409, "not_extended", "This hold was not extended", "It has ended, or the new date is not later than the current one");
      await audit(tx, "hold.extend", "hold", id, { until });
      return { id, until };
    });
  }

  release(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.hold.write");
      const artworkId = await this.lockHold(tx, id);
      if (!(await this.close(tx, id, artworkId, "released"))) throw new Problem(409, "already_released", "This hold has already ended");
      return { id };
    });
  }

  joinWaitlist(actor: Actor, artworkId: string, contactId: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.hold.write");
      const work = await lockWork(tx, artworkId);
      await checkContact(tx, contactId);
      if (!["on_hold", "reserved", "sold"].includes(work.status)) {
        throw new Problem(409, "no_waitlist", "This work has no waitlist", work.status === "available" ? "It is available: place a hold instead" : undefined);
      }
      const id = uuidv7();
      const { rowCount } = await tx.query(
        `INSERT INTO waitlist (id, tenant_id, artwork_id, contact_id, added_by) VALUES ($1, app_tenant(), $2, $3, app_user())
         ON CONFLICT (artwork_id, contact_id) DO NOTHING`,
        [id, artworkId, contactId],
      );
      if (!rowCount) throw new Problem(409, "already_waiting", "They are already on the waitlist");
      await audit(tx, "waitlist.join", "waitlist", id, { artwork_id: artworkId, contact_id: contactId });
      return { id };
    });
  }

  leaveWaitlist(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.hold.write");
      const { rows } = await tx.query("DELETE FROM waitlist WHERE id = $1 RETURNING artwork_id, contact_id", [id]);
      if (!rows[0]) throw NOT_FOUND;
      await audit(tx, "waitlist.leave", "waitlist", id, rows[0]);
      return { id };
    });
  }

  /** The expiry job (INV-R2): releases holds that ended and alerts owners a day before. Runs every minute. */
  async settleDue(): Promise<void> {
    const { rows } = await this.db.tx({}, (tx) => tx.query<{ tenant_id: string; hold_id: string }>("SELECT * FROM due_holds()"));
    // One that fails is tried again next minute and must not keep the others waiting.
    for (const { tenant_id, hold_id } of rows) await this.settle(tenant_id, hold_id).catch((e) => this.log.error(`hold ${hold_id}: ${e.message}`));
  }

  private settle(tenantId: string, id: string) {
    return this.db.tx({ tenantId }, async (tx) => {
      const artworkId = await this.lockHold(tx, id);
      // Asked again under the lock: it may have been extended, released or settled meanwhile.
      const ended = (await tx.query("SELECT 1 FROM holds WHERE id = $1 AND released_at IS NULL AND upper(period) <= now()", [id])).rowCount;
      if (ended) {
        await this.close(tx, id, artworkId, "expired");
        return emit(tx, "hold.expired", id);
      }
      const alerted = await tx.query(
        `UPDATE holds SET expiring_notified_at = now()
          WHERE id = $1 AND released_at IS NULL AND expiring_notified_at IS NULL AND upper(period) <= now() + interval '1 day'`,
        [id],
      );
      if (alerted.rowCount) await emit(tx, "hold.expiring", id);
    });
  }

  /** Locks the held work, as every change to its holds must, and returns its id. */
  private async lockHold(tx: Tx, id: string): Promise<string> {
    const { rows } = await tx.query<{ artwork_id: string }>("SELECT e.artwork_id FROM holds h JOIN editions e ON e.id = h.edition_id WHERE h.id = $1", [id]);
    if (!rows[0]) throw NOT_FOUND;
    return (await lockWork(tx, rows[0].artwork_id)).id;
  }

  private async close(tx: Tx, id: string, artworkId: string, reason: "released" | "expired"): Promise<boolean> {
    const { rowCount } = await tx.query("UPDATE holds SET released_at = now(), release_reason = $2 WHERE id = $1 AND released_at IS NULL", [id, reason]);
    if (!rowCount) return false;
    await syncHoldStatus(tx, artworkId);
    await audit(tx, reason === "expired" ? "hold.expire" : "hold.release", "hold", id);
    return true;
  }
}
