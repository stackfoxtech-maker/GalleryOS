import { Injectable } from "@nestjs/common";
import { ownOnly, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { VISIBLE } from "./contacts.service.js";
import { hold, write } from "./threads.service.js";

export const STAGES = ["new", "qualified", "presented", "negotiating", "on_approval", "won", "lost"] as const;
/** The notice the visitor accepts before the gallery gets their contact details (§12.7). Bump it when the wording changes. */
export const NOTICE_VERSION = "enq-1.0";
/** §12.7 anti-abuse. shortcut: the bible limits new accounts only; everyone gets it until accounts carry an age or trust level. */
const DAILY_LIMIT = 5;

export interface NewEnquiry {
  /** The works asked about, also of several galleries; or one gallery when it is about none. */
  artworks: string[];
  gallery: string | null;
  name: string;
  phone: string | null;
  message: string;
  /** The short link the visitor came through, if any (LHB-009). */
  via: string | null;
  /** Tell them when a work that is held, reserved or sold is free again. */
  waitlist: boolean;
}

const NOT_FOUND = new Problem(404, "not_found", "Enquiry not found");

const ROW = `e.id, e.stage, e.message, e.channel, e.utm, e.created_at, e.first_reply_at,
  jsonb_build_object('id', c.id, 'name', coalesce(e.sender_name, c.full_name), 'email', CASE WHEN c.erasure_requested_at IS NULL THEN coalesce(e.sender_email, c.email) END,
                     'phone', CASE WHEN c.erasure_requested_at IS NULL THEN coalesce(e.sender_phone, c.phone) END, 'closed', c.erasure_requested_at IS NOT NULL) AS contact,
  CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('id', a.id, 'title', a.title, 'slug', a.slug, 'inventory_no', a.inventory_no) END AS artwork`;
const FROM = `enquiries e JOIN contacts c ON c.id = e.contact_id LEFT JOIN artworks a ON a.id = e.artwork_id`;

@Injectable()
export class EnquiriesService {
  constructor(private readonly db: Db) {}

  /**
   * S-PUB-03, S-PUB-05, S-ACC-02 / §27.5: a signed-in visitor asks about published works or writes to a gallery, having accepted that the gallery
   * gets their name and contact. One transaction: contact, consent, conversation, enquiries and the outbox event, for each gallery.
   * The email is the account's own, which the one-time code proved; name and phone are as typed. What they typed
   * stays with the enquiry: a contact the gallery already keeps under that email is linked, never overwritten.
   */
  create(actor: Actor, input: NewEnquiry) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const galleries = new Map<string, (string | null)[]>();
      let sent = 0;
      for (const artwork of input.artworks.length ? input.artworks : [null]) {
        const { rows } = await tx.query<{ tenant_id: string; artwork_id: string | null; sent_today: number }>(
          "SELECT tenant_id, artwork_id, sent_today FROM enquiry_target($1, $2)",
          [artwork, input.gallery],
        );
        if (!rows[0]) throw new Problem(404, "not_found", artwork ? "This work is not listed" : "This gallery is not listed");
        sent = rows[0].sent_today;
        galleries.set(rows[0].tenant_id, [...(galleries.get(rows[0].tenant_id) ?? []), rows[0].artwork_id]);
      }
      if (sent + galleries.size > DAILY_LIMIT) {
        throw new Problem(429, "too_many_enquiries", "You have sent a lot of enquiries today", "Try again tomorrow");
      }
      const done = [];
      // Always in the same order, so two of their enquiries cannot block each other.
      for (const [tenant, works] of [...galleries].sort(([a], [b]) => (a < b ? -1 : 1))) done.push(await this.ask(tx, tenant, works, input));
      return { ...done[0]!, status: "new", galleries: done.length };
    });
  }

  private async ask(tx: Tx, tenant: string, works: (string | null)[], input: NewEnquiry) {
    await tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
    const blocked = await tx.query("SELECT 1 FROM reactions r JOIN gallery_profiles g ON g.id = r.target_id WHERE r.target_type = 'gallery' AND r.kind = 'hide' AND g.tenant_id = app_tenant()");
    if (blocked.rowCount) throw new Problem(409, "blocked", "You blocked this gallery", "Allow it again to write to it");

    await tx.query(
      `UPDATE contacts SET user_id = app_user() WHERE id = (SELECT id FROM contacts WHERE user_id IS NULL AND merged_into IS NULL AND erased_at IS NULL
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
    await tx.query("SELECT share_again()"); // after taking their details back, before they were erased
    await tx.query(
      `INSERT INTO consents (id, tenant_id, subject_user_id, contact_id, purpose, action, notice_version, source)
       VALUES ($1, app_tenant(), app_user(), $2, 'enquiry_contact_share', 'granted', $3, $4)`,
      [uuidv7(), contactId, NOTICE_VERSION, works[0] ? "artwork_page" : "gallery_page"],
    );
    const thread = (
      await tx.query<{ id: string; spam: boolean }>(
        `INSERT INTO threads (id, tenant_id, user_id, contact_id) VALUES ($1, app_tenant(), app_user(), $2)
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET left_at = NULL, contact_id = EXCLUDED.contact_id RETURNING id, spam_at IS NOT NULL AS spam`,
        [uuidv7(), contactId],
      )
    ).rows[0]!;
    const { id: message, held } = await write(tx, thread.id, false, { body: input.message });
    const ids: string[] = [];
    for (const work of works) {
      ids.push(uuidv7());
      await tx.query(
        `INSERT INTO enquiries (id, tenant_id, contact_id, artwork_id, channel, utm, message, sender_name, sender_email, sender_phone, message_id)
         VALUES ($1, app_tenant(), $2, $3, 'network', $4, $5, $6, app_user_email(), $7, $8)`,
        [ids.at(-1), contactId, work, input.via ? JSON.stringify({ link_id: input.via }) : null, input.message, input.name, input.phone, message],
      );
    }
    if (input.waitlist) {
      await tx.query(
        `INSERT INTO waitlist (id, tenant_id, artwork_id, contact_id, added_by) SELECT gen_random_uuid(), app_tenant(), a.id, $2, app_user()
           FROM artworks a WHERE a.id = ANY ($1::uuid[]) AND a.status IN ('on_hold','reserved','sold') ON CONFLICT (artwork_id, contact_id) DO NOTHING`,
        [works, contactId],
      );
    }
    if (held) await hold(tx, message); // its email goes out when a moderator lets it through
    else if (!thread.spam) await emit(tx, "enquiry.received", ids[0]!, { artwork_id: works[0], contact_id: contactId });
    return { id: ids[0]!, thread_id: thread.id };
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
      if (change.replied) await tx.query("UPDATE threads SET waiting_since = NULL WHERE id = (SELECT m.thread_id FROM messages m JOIN enquiries e ON e.message_id = m.id WHERE e.id = $1)", [id]);
      await audit(tx, "enquiry.update", "enquiry", id, change);
      return rows[0];
    });
  }

  private async find(tx: Tx, id: string) {
    const { rows } = await tx.query(`SELECT ${ROW}, e.contact_id, (SELECT m.thread_id FROM messages m WHERE m.id = e.message_id) AS thread_id,
      EXISTS (SELECT 1 FROM waitlist w WHERE w.artwork_id = e.artwork_id AND w.contact_id = e.contact_id) AS on_waitlist FROM ${FROM} WHERE e.id = $1 AND ${VISIBLE("$2")}`, [
      id,
      await ownOnly(tx, "crm.contact.read"),
    ]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }
}
