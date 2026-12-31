import { Injectable, Logger } from "@nestjs/common";
import { hasPermission, ownOnly, requirePermission, unlimited } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { checkContact, VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { copyRow, type Copy } from "./availability.js";
import { END_OF_DAY, HoldsService, lockWork } from "./holds.service.js";
import { discountLimit, InvoicesService, KINDS, overLimit } from "./invoices.service.js";

export const SIDES = ["collector", "gallery"] as const;
type Side = (typeof SIDES)[number];

/** An amount that somebody names, and until when it stands. */
export interface Named {
  by: Side;
  amount: number;
  until: string; // YYYY-MM-DD, the last day
  note: string | null;
}
export interface NewOffer extends Named {
  artworkId: string;
  contactId: string;
  copy: Copy | null;
}
export interface Acceptance {
  /** The last step the person saw, so that nobody agrees to an amount that has just changed. */
  move: string;
  holdDays: number;
  skipWaitlist: boolean;
}

interface Offer {
  id: string;
  artwork_id: string;
  edition_id: string | null;
  copy_kind: Copy["kind"] | null;
  copy_no: number | null;
  contact_id: string;
  owner_id: string;
  status: "open" | "accepted" | "declined" | "expired";
  amount_minor: number;
  currency: string;
  from_gallery: boolean;
  late: boolean;
  invoice_id: string | null;
  list_minor: number | null;
  work: string;
  contact: string;
  move: string;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const FROM = `offers o JOIN artworks a ON a.id = o.artwork_id JOIN contacts c ON c.id = o.contact_id JOIN users u ON u.id = o.owner_id
  LEFT JOIN editions e ON e.id = o.edition_id LEFT JOIN invoices i ON i.id = o.invoice_id`;
const FIELDS = `o.id, o.status, o.amount_minor, o.currency, o.from_gallery, o.expires_at - interval '1 second' AS until, o.closed_at, o.created_at, u.display_name AS owner,
  CASE WHEN o.edition_id IS NOT NULL THEN edition_label(e.kind, e.copy_no, a.edition_size) END AS copy,
  CASE WHEN $2 AND a.currency = o.currency THEN coalesce(e.price_minor, a.retail_price_minor) END AS list_minor,
  jsonb_build_object('id', c.id, 'name', c.full_name) AS contact, jsonb_build_object('id', a.id, 'title', a.title, 'inventory_no', a.inventory_no) AS artwork,
  CASE WHEN i.id IS NOT NULL THEN jsonb_build_object('id', i.id, 'kind', i.kind, 'number', i.number, 'status', i.status) END AS invoice`;

/**
 * S-SAL-01, CRM-002: offers and counter-offers that collectors make in person, by phone or in messages, written down by
 * the gallery. An offer agreed to holds the work, and becomes a quote or an invoice at that price. Below the gallery's
 * discount limit only someone who may approve discounts can agree (§6.7). Another advisor's collectors' offers are not shown.
 * shortcut: collectors do not make offers on the site themselves (WEB-012, MSG-005, R2); lists show 100 at a time.
 */
@Injectable()
export class OffersService {
  private readonly log = new Logger(OffersService.name);

  constructor(
    private readonly db: Db,
    private readonly holds: HoldsService,
    private readonly invoices: InvoicesService,
  ) {}

  list(actor: Actor, filter: { closed: boolean; artworkId: string | null }) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.offer.write");
      const { rows } = await tx.query(
        `SELECT ${FIELDS} FROM ${FROM}
          WHERE ${VISIBLE("$1")} AND ($3::uuid IS NULL OR a.id = $3) AND (o.status <> 'open') = $4
          ORDER BY CASE WHEN o.status = 'open' THEN o.expires_at END, o.closed_at DESC NULLS LAST, o.id LIMIT 100`,
        [await ownOnly(tx, "crm.contact.read"), await hasPermission(tx, "inventory.price.read"), filter.artworkId, filter.closed],
      );
      return { offers: rows };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.offer.write");
      const offer = await this.visible(tx, id);
      const { rows } = await tx.query(`SELECT ${FIELDS} FROM ${FROM} WHERE ${VISIBLE("$1")} AND o.id = $3`, [false, await hasPermission(tx, "inventory.price.read"), id]);
      const moves = await tx.query(
        `SELECT m.id, m.kind, m.from_gallery, m.amount_minor, m.note, m.created_at, u.display_name AS by FROM offer_moves m LEFT JOIN users u ON u.id = m.user_id
          WHERE m.offer_id = $1 ORDER BY m.id`,
        [id],
      );
      const first = (await tx.query("SELECT contact_id FROM waitlist WHERE artwork_id = $1 ORDER BY id LIMIT 1", [offer.artwork_id])).rows[0];
      return {
        ...rows[0],
        moves: moves.rows,
        needs_approval: offer.status === "open" && !offer.from_gallery && (await this.tooLow(tx, offer, offer.amount_minor)),
        others_waiting: Boolean(first && first.contact_id !== offer.contact_id),
      };
    });
  }

  create(actor: Actor, input: NewOffer) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.offer.write");
      const work = await lockWork(tx, input.artworkId); // also keeps two people from writing down the same offer at once
      await checkContact(tx, input.contactId);
      // As for holds, a proof can be sold after the numbered copies are.
      const proof = input.copy && input.copy.kind !== "numbered" && work.status === "sold";
      if (!proof && !["available", "on_hold", "reserved"].includes(work.status)) {
        throw new Problem(409, "not_available", "This work is not for sale", `It is ${work.status.replace(/_/g, " ")}`);
      }
      const open = (await tx.query("SELECT id FROM offers WHERE artwork_id = $1 AND contact_id = $2 AND status = 'open'", [work.id, input.contactId])).rowCount;
      if (open) throw new Problem(409, "already_open", "They already have an open offer on this work", "Add a counter-offer to it instead");
      const edition = input.copy && (await copyRow(tx, work.id, input.copy));
      const id = uuidv7();
      await tx.query(
        `INSERT INTO offers (id, tenant_id, artwork_id, edition_id, contact_id, owner_id, amount_minor, currency, from_gallery, expires_at)
         SELECT $1, app_tenant(), a.id, $3, $4, app_user(), $5, a.currency, $6, ${END_OF_DAY("$7")} FROM artworks a WHERE a.id = $2`,
        [id, work.id, edition, input.contactId, input.amount, input.by === "gallery", input.until],
      );
      await this.checkOurs(tx, await this.visible(tx, id), input);
      await this.move(tx, id, "offer", input.by, input.amount, input.note);
      await audit(tx, "offer.create", "offer", id, { artwork_id: work.id, contact_id: input.contactId, by: input.by, amount_minor: input.amount, until: input.until });
      return { id };
    });
  }

  counter(actor: Actor, id: string, seen: string, input: Named) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.offer.write");
      const offer = await this.lockOpen(tx, id, seen);
      await this.checkOurs(tx, offer, input);
      await tx.query(`UPDATE offers SET amount_minor = $2, from_gallery = $3, expires_at = ${END_OF_DAY("$4")}, expiring_notified_at = NULL WHERE id = $1`, [
        id, input.amount, input.by === "gallery", input.until,
      ]);
      await this.move(tx, id, "counter", input.by, input.amount, input.note);
      await audit(tx, "offer.counter", "offer", id, { by: input.by, amount_minor: input.amount, until: input.until });
      return { id };
    });
  }

  accept(actor: Actor, id: string, input: Acceptance) {
    return this.db.tx(actor, (tx) => this.acceptIn(tx, id, input));
  }

  /** The other side agrees to the last amount, and the work is held for the collector so that nobody sells it meanwhile. */
  async acceptIn(tx: Tx, id: string, input: Acceptance) {
    await requirePermission(tx, "sales.offer.write");
    const offer = await this.lockOpen(tx, id, input.move);
    // What the gallery itself named was checked then.
    if (!offer.from_gallery && (await this.tooLow(tx, offer, offer.amount_minor))) {
      throw new Problem(409, "over_limit", "This is below what you may agree to", "A director or the owner has to approve it");
    }
    const until = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(Date.now() + input.holdDays * 86_400_000);
    await this.holds.keepFor(tx, {
      artworkId: offer.artwork_id, contactId: offer.contact_id, until, note: null, skipWaitlist: input.skipWaitlist, ownerId: offer.owner_id,
      copy: offer.copy_kind && { kind: offer.copy_kind, no: offer.copy_no! },
    });
    await this.close(tx, offer, "accept", offer.from_gallery ? "collector" : "gallery", null);
    await audit(tx, "offer.accept", "offer", id, { amount_minor: offer.amount_minor, hold_until: until });
    return { id };
  }

  /** Either side can say no, also to its own offer. */
  decline(actor: Actor, id: string, seen: string, by: Side, note: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.offer.write");
      const offer = await this.lockOpen(tx, id, seen);
      await this.close(tx, offer, "decline", by, note);
      await audit(tx, "offer.decline", "offer", id, { by });
      return { id };
    });
  }

  /** A draft at the agreed price. Issuing it needs no second approval: agreeing to the price was the decision. */
  invoice(actor: Actor, id: string, kind: (typeof KINDS)[number]) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.offer.write");
      const offer = await this.visible(tx, id, true);
      if (offer.status !== "accepted") throw new Problem(409, "not_accepted", "This offer is not agreed", "Only an offer that both sides agreed to can be invoiced");
      if (offer.invoice_id && (await tx.query("SELECT 1 FROM invoices WHERE id = $1 AND status <> 'cancelled'", [offer.invoice_id])).rowCount) {
        throw new Problem(409, "already_invoiced", "This offer already has a document", "Open it from the offer");
      }
      if (offer.currency !== "INR") throw new Problem(409, "currency", "Invoices are in rupees for now", `This offer is in ${offer.currency}`);
      const copy = offer.copy_kind && { kind: offer.copy_kind, no: offer.copy_no! };
      const made = await this.invoices.createIn(tx, { kind, contactId: offer.contact_id, artworkId: offer.artwork_id, copy }, offer.amount_minor);
      await tx.query("UPDATE offers SET invoice_id = $2 WHERE id = $1", [id, made.id]);
      return made;
    });
  }

  /** What an approver is asked, in words. It also proves that the asker may see the offer. */
  async describe(tx: Tx, id: string, move: string): Promise<string> {
    const o = await this.lockOpen(tx, id, move);
    const money = (minor: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: o.currency }).format(minor / 100);
    return `Agree to ${money(o.amount_minor)} from ${o.contact} for ${o.work}${o.list_minor ? `, priced ${money(o.list_minor)}` : ""}`;
  }

  /** Runs every minute with the holds: ends offers that ran out and reminds their owners a day before. */
  async settleDue(): Promise<void> {
    const { rows } = await this.db.tx({}, (tx) => tx.query<{ tenant_id: string; offer_id: string }>("SELECT * FROM due_offers()"));
    for (const { tenant_id, offer_id } of rows) await this.settle(tenant_id, offer_id).catch((e) => this.log.error(`offer ${offer_id}: ${e.message}`));
  }

  private settle(tenantId: string, id: string) {
    return this.db.tx({ tenantId }, async (tx) => {
      const offer = (await tx.query<Offer>("SELECT id, amount_minor, status, expires_at <= now() AS late FROM offers WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (offer?.status !== "open") return; // answered meanwhile
      if (offer.late) {
        await this.close(tx, offer, "expire", null, null);
        await audit(tx, "offer.expire", "offer", id);
        return emit(tx, "offer.expired", id);
      }
      const reminded = await tx.query("UPDATE offers SET expiring_notified_at = now() WHERE id = $1 AND expiring_notified_at IS NULL AND expires_at <= now() + interval '1 day'", [id]);
      if (reminded.rowCount) await emit(tx, "offer.expiring", id);
    });
  }

  private async visible(tx: Tx, id: string, lock = false): Promise<Offer> {
    const { rows } = await tx.query<Offer>(
      `SELECT o.id, o.artwork_id, o.edition_id, e.kind AS copy_kind, e.copy_no, o.contact_id, o.owner_id, o.status, o.amount_minor, o.currency, o.from_gallery, o.invoice_id,
              o.expires_at <= now() AS late, CASE WHEN a.currency = o.currency THEN coalesce(e.price_minor, a.retail_price_minor) END AS list_minor,
              a.title || ' (' || a.inventory_no || ')' AS work, c.full_name AS contact
         FROM ${FROM} WHERE o.id = $1 AND ${VISIBLE("$2")} ${lock ? "FOR UPDATE OF o" : ""}`,
      [id, await ownOnly(tx, "crm.contact.read")],
    );
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  private async lockOpen(tx: Tx, id: string, seen: string): Promise<Offer> {
    const offer = await this.visible(tx, id, true);
    if (offer.status !== "open" || offer.late) throw new Problem(409, "closed", "This offer is closed", offer.status === "open" ? "It ran out" : `It was ${offer.status}`);
    const last = (await tx.query<{ id: string }>("SELECT id FROM offer_moves WHERE offer_id = $1 ORDER BY id DESC LIMIT 1", [id])).rows[0];
    if (last?.id !== seen) throw new Problem(409, "stale_version", "This offer has just changed", "Reload to see the new amount, then answer again");
    return offer;
  }

  private async tooLow(tx: Tx, offer: Offer, amount: number): Promise<boolean> {
    return overLimit(offer.list_minor ?? 0, amount, await discountLimit(tx)) && !(await unlimited(tx, "sales.discount.approve"));
  }

  /** The gallery is bound by what it names itself, so the limit counts there too. */
  private async checkOurs(tx: Tx, offer: Offer, named: Named) {
    if (named.by === "gallery" && (await this.tooLow(tx, offer, named.amount))) {
      throw new Problem(409, "over_limit", "This is below what you may offer", "Name a higher price, or write down the collector's offer and ask for approval of it");
    }
  }

  private async close(tx: Tx, offer: Pick<Offer, "id" | "amount_minor">, kind: "accept" | "decline" | "expire", by: Side | null, note: string | null) {
    const status = { accept: "accepted", decline: "declined", expire: "expired" }[kind];
    await tx.query("UPDATE offers SET status = $2, closed_at = now() WHERE id = $1", [offer.id, status]);
    await this.move(tx, offer.id, kind, by, offer.amount_minor, note);
  }

  private move(tx: Tx, offer: string, kind: string, by: Side | null, amount: number, note: string | null) {
    return tx.query(
      `INSERT INTO offer_moves (id, tenant_id, offer_id, kind, from_gallery, amount_minor, note, user_id)
       VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, CASE WHEN $4::boolean IS NOT NULL THEN app_user() END)`,
      [uuidv7(), offer, kind, by && by === "gallery", amount, note],
    );
  }
}
