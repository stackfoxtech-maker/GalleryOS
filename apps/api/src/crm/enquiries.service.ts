import { Injectable } from "@nestjs/common";
import { ownOnly, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { VISIBLE } from "./contacts.service.js";

export const STAGES = ["new", "qualified", "presented", "negotiating", "on_approval", "won", "lost"] as const;
/** The notice the visitor accepts before the gallery gets their contact details (§12.7). Bump it when the wording changes. */
export const NOTICE_VERSION = "enq-1.0";
/** §12.7 anti-abuse. shortcut: the bible limits new accounts only; everyone gets it until accounts carry an age or trust level. */
const DAILY_LIMIT = 5;

export interface NewEnquiry {
  /** The work asked about, or the gallery when it is about none. */
  artwork: string | null;
  gallery: string | null;
  name: string;
  phone: string | null;
  message: string;
  /** The short link the visitor came through, if any (LHB-009). */
  via: string | null;
}

const NOT_FOUND = new Problem(404, "not_found", "Enquiry not found");

const ROW = `e.id, e.stage, e.message, e.channel, e.utm, e.created_at, e.first_reply_at,
  jsonb_build_object('id', c.id, 'name', coalesce(e.sender_name, c.full_name), 'email', coalesce(e.sender_email, c.email),
                     'phone', coalesce(e.sender_phone, c.phone)) AS contact,
  CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('id', a.id, 'title', a.title, 'slug', a.slug, 'inventory_no', a.inventory_no) END AS artwork`;
const FROM = `enquiries e JOIN contacts c ON c.id = e.contact_id LEFT JOIN artworks a ON a.id = e.artwork_id`;

@Injectable()
export class EnquiriesService {
  constructor(private readonly db: Db) {}

  /**
   * S-PUB-03, S-PUB-05 / §27.5: a signed-in visitor asks about a published work or writes to a gallery, having accepted that the gallery gets
   * their name and contact. One transaction: contact, consent, enquiry and the outbox event.
   * The email is the account's own, which the one-time code proved; name and phone are as typed. What they typed
   * stays with the enquiry: a contact the gallery already keeps under that email is linked, never overwritten.
   */
  create(userId: string, input: NewEnquiry) {
    return this.db.tx({ userId }, async (tx) => {
      const { rows } = await tx.query<{ tenant_id: string; artwork_id: string | null; sent_today: number }>(
        "SELECT tenant_id, artwork_id, sent_today FROM enquiry_target($1, $2)",
        [input.artwork, input.gallery],
      );
      const target = rows[0];
      if (!target) throw new Problem(404, "not_found", input.artwork ? "This work is not listed" : "This gallery is not listed");
      if (target.sent_today >= DAILY_LIMIT) {
        throw new Problem(429, "too_many_enquiries", "You have sent a lot of enquiries today", "Try again tomorrow");
      }
      await tx.query("SELECT set_config('app.tenant_id', $1, true)", [target.tenant_id]);

      await tx.query(
        `UPDATE contacts SET user_id = app_user() WHERE id = (SELECT id FROM contacts WHERE user_id IS NULL AND merged_into IS NULL
            AND email = app_user_email() ORDER BY id LIMIT 1) AND user_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM contacts WHERE user_id = app_user())`,
      );
      const contact = await tx.query<{ id: string }>(
        `INSERT INTO contacts (id, tenant_id, user_id, full_name, email, phone)
         VALUES ($1, app_tenant(), app_user(), $2, app_user_email(), $3)
         ON CONFLICT (tenant_id, user_id) DO UPDATE
            SET email = coalesce(contacts.email, EXCLUDED.email), phone = coalesce(contacts.phone, EXCLUDED.phone)
         RETURNING coalesce(merged_into, id) AS id`,
        [uuidv7(), input.name, input.phone],
      );
      const contactId = contact.rows[0]!.id;
      await tx.query(
        `INSERT INTO consents (id, tenant_id, subject_user_id, contact_id, purpose, action, notice_version, source)
         VALUES ($1, app_tenant(), app_user(), $2, 'enquiry_contact_share', 'granted', $3, $4)`,
        [uuidv7(), contactId, NOTICE_VERSION, input.artwork ? "artwork_page" : "gallery_page"],
      );
      const id = uuidv7();
      await tx.query(
        `INSERT INTO enquiries (id, tenant_id, contact_id, artwork_id, channel, utm, message, sender_name, sender_email, sender_phone)
         VALUES ($1, app_tenant(), $2, $3, 'network', $4, $5, $6, app_user_email(), $7)`,
        [id, contactId, target.artwork_id, input.via ? JSON.stringify({ link_id: input.via }) : null, input.message, input.name, input.phone],
      );
      await emit(tx, "enquiry.received", id, { artwork_id: target.artwork_id, contact_id: contactId });
      return { id, status: "new" };
    });
  }

  /** S-CRM-03 inbox, newest first, 50 at a time. */
  list(actor: Actor, filter: { stage: string | null; before: string | null }) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      const { rows } = await tx.query(
        `SELECT ${ROW} FROM ${FROM}
          WHERE ($1::text IS NULL OR e.stage = $1) AND ($2::uuid IS NULL OR e.id < $2) AND ${VISIBLE("$3")}
          ORDER BY e.id DESC LIMIT 51`,
        [filter.stage, filter.before, await ownOnly(tx, "crm.contact.read")],
      );
      const page = rows.slice(0, 50);
      return { enquiries: page, next: rows.length > 50 ? page.at(-1)!.id : null };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      const { contact_id, ...rest } = await this.find(tx, id);
      const consents = (
        await tx.query("SELECT purpose, action, notice_version, source, at FROM consents WHERE contact_id IN (SELECT id FROM contacts WHERE id = $1 OR merged_into = $1) ORDER BY at", [contact_id])
      ).rows;
      return { ...rest, consents };
    });
  }

  /** Moves the stage and records the first reply, which the median-response measure reads (§3, S-CRM-03). */
  update(actor: Actor, id: string, change: { stage?: (typeof STAGES)[number]; replied?: boolean }) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.write");
      await this.find(tx, id);
      const { rows } = await tx.query(
        `UPDATE enquiries SET stage = coalesce($2, stage),
                first_reply_at = CASE WHEN $3 THEN coalesce(first_reply_at, now()) ELSE first_reply_at END
          WHERE id = $1 RETURNING id, stage, first_reply_at`,
        [id, change.stage ?? null, change.replied === true],
      );
      await audit(tx, "enquiry.update", "enquiry", id, change);
      return rows[0];
    });
  }

  private async find(tx: Tx, id: string) {
    const { rows } = await tx.query(`SELECT ${ROW}, e.contact_id FROM ${FROM} WHERE e.id = $1 AND ${VISIBLE("$2")}`, [
      id,
      await ownOnly(tx, "crm.contact.read"),
    ]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }
}
