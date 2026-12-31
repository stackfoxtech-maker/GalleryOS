import { Injectable } from "@nestjs/common";
import { ownOnly, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";

export const TYPES = ["collector", "designer", "institution", "press", "vendor"] as const;
export const ACTIVITY_KINDS = ["note", "call", "visit", "meeting"] as const;

export interface ContactInput {
  full_name: string;
  email: string | null;
  phone: string | null;
  types: string[];
  tags: string[];
  interests: string[];
  budget_band: string | null;
  advisor_id: string | null;
}

/**
 * S-CRM-01 "SAL(own+shared)": with `ownOnly` true, a person sees contacts they advise and contacts nobody advises.
 * For queries that name the contacts table `c`; `param` is the placeholder holding ownOnly's answer.
 */
export const VISIBLE = (param: string) => `(NOT ${param}::boolean OR c.advisor_id IS NULL OR c.advisor_id = app_user())`;

/** For writes that name a contact: one of this person's, not merged away, and not one whose person took their details back. */
export async function checkContact(tx: Tx, id: string): Promise<void> {
  const { rowCount } = await tx.query(`SELECT 1 FROM contacts c WHERE c.id = $1 AND c.merged_into IS NULL AND c.erasure_requested_at IS NULL AND ${VISIBLE("$2")}`, [
    id,
    await ownOnly(tx, "crm.contact.read"),
  ]);
  if (!rowCount) throw new Problem(400, "invalid_request", "The request is not valid", "contact_id is not one of your contacts");
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const ERASED = new Problem(409, "erasure_requested", "This person took their details back", "The record can no longer be changed");
const FIELDS = "c.id, c.full_name, c.email, c.phone, c.types, c.tags, c.interests, c.budget_band, c.advisor_id";
const digits = (column: string) => `right(regexp_replace(${column}, '\\D', '', 'g'), 10)`;

/** Staff who can answer collectors, so may be a contact's advisor. */
export const ADVISORS = `SELECT DISTINCT u.id, u.display_name AS name
   FROM memberships m JOIN users u ON u.id = m.user_id JOIN member_roles mr ON mr.membership_id = m.id
   JOIN role_permissions rp ON rp.role_id = mr.role_id
  WHERE m.tenant_id = app_tenant() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now())
    AND rp.permission_key = 'crm.contact.write' AND rp.mode = 'allow'`;

async function find(tx: Tx, id: string, lock = false) {
  const own = await ownOnly(tx, "crm.contact.read");
  const { rows } = await tx.query(
    `SELECT ${FIELDS}, c.user_id, c.merged_into, c.created_at, c.erasure_requested_at, c.erased_at FROM contacts c WHERE c.id = $1 AND ${VISIBLE("$2")} ${lock ? "FOR UPDATE" : ""}`,
    [id, own],
  );
  if (!rows[0]) throw NOT_FOUND;
  if (lock && rows[0].erasure_requested_at) throw ERASED;
  return rows[0];
}

/** An advisor who has since left may stay on a contact, but only current staff can be chosen. */
async function checkAdvisor(tx: Tx, id: string | null, current?: string | null) {
  if (!id || id === current) return;
  const { rowCount } = await tx.query(`SELECT 1 FROM (${ADVISORS}) s WHERE s.id = $1`, [id]);
  if (!rowCount) throw new Problem(400, "invalid_request", "The request is not valid", "advisor_id is not someone who can look after contacts");
}

const values = (i: ContactInput) => [i.full_name, i.email, i.phone, i.types, i.tags, i.interests, i.budget_band, i.advisor_id];

/**
 * S-CRM-01 contacts and S-CRM-02 contact 360.
 * shortcut: no import, export (needs approvals, S-DSH-05), segments, relationships, important dates, PAN or
 * follow-up tasks yet, and the last save wins when two people edit one contact.
 */
@Injectable()
export class ContactsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, filter: { q: string | null; type: string | null; before: string | null }) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      const own = await ownOnly(tx, "crm.contact.read");
      const { rows } = await tx.query(
        `SELECT ${FIELDS}, u.display_name AS advisor,
                greatest(c.created_at, (SELECT max(e.created_at) FROM enquiries e WHERE e.contact_id = c.id),
                         (SELECT max(x.created_at) FROM activities x WHERE x.contact_id = c.id),
                         (SELECT max(h.created_at) FROM holds h WHERE h.contact_id = c.id)) AS last_touch
           FROM contacts c LEFT JOIN users u ON u.id = c.advisor_id
          WHERE c.merged_into IS NULL AND c.erasure_requested_at IS NULL AND ${VISIBLE("$1")}
            AND ($2::text IS NULL OR c.full_name ILIKE '%' || $2 || '%' OR c.email ILIKE '%' || $2 || '%' OR c.phone LIKE '%' || $2 || '%'
                 OR lower($2) = ANY (c.tags) OR lower($2) = ANY (c.interests))
            AND ($3::text IS NULL OR $3 = ANY (c.types)) AND ($4::uuid IS NULL OR c.id < $4)
          ORDER BY c.id DESC LIMIT 51`,
        [own, filter.q, filter.type, filter.before],
      );
      const page = rows.slice(0, 50);
      return { contacts: page, next: rows.length > 50 ? page.at(-1)!.id : null };
    });
  }

  advisors(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      return (await tx.query(`${ADVISORS} ORDER BY name, u.id`)).rows;
    });
  }

  /** The contact, who else may be the same person, and their consent history (also from merged records). */
  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      const { user_id, ...contact } = await find(tx, id);
      const own = await ownOnly(tx, "crm.contact.read");
      const duplicates = contact.merged_into || contact.erasure_requested_at
        ? []
        : (
            await tx.query(
              `SELECT c.id, c.full_name, c.email, c.phone FROM contacts c, contacts t
                WHERE t.id = $1 AND c.id <> t.id AND c.merged_into IS NULL AND c.erasure_requested_at IS NULL AND ${VISIBLE("$2")}
                  AND (c.email = t.email OR lower(c.full_name) = lower(t.full_name)
                       OR (length(${digits("t.phone")}) >= 8 AND ${digits("c.phone")} = ${digits("t.phone")}))
                ORDER BY c.id LIMIT 10`,
              [id, own],
            )
          ).rows;
      const consents = (
        await tx.query(
          `SELECT purpose, action, notice_version, source, at FROM consents
            WHERE contact_id IN (SELECT id FROM contacts WHERE id = $1 OR merged_into = $1) ORDER BY at DESC`,
          [id],
        )
      ).rows;
      const kept = contact.erasure_requested_at ? (await tx.query("SELECT what, until FROM erasure_state($1)", [id])).rows[0] : null;
      return { ...contact, has_account: Boolean(user_id), duplicates, consents, kept };
    });
  }

  /** Everything that happened with this person, newest first. shortcut: the last 100 entries. */
  timeline(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      await find(tx, id);
      const { rows } = await tx.query(
        `SELECT * FROM (
           SELECT e.id, 'enquiry' AS kind, e.created_at AS at, e.message AS body, a.title AS artwork, a.id AS artwork_id, NULL AS by
             FROM enquiries e LEFT JOIN artworks a ON a.id = e.artwork_id WHERE e.contact_id = $1
           UNION ALL
           SELECT x.id, x.kind, x.created_at, x.body, NULL, NULL, u.display_name
             FROM activities x JOIN users u ON u.id = x.created_by WHERE x.contact_id = $1
           UNION ALL
           SELECT h.id, 'hold', h.created_at, h.note, a.title, a.id, u.display_name
             FROM holds h JOIN editions e ON e.id = h.edition_id JOIN artworks a ON a.id = e.artwork_id
             JOIN users u ON u.id = h.owner_id WHERE h.contact_id = $1
           UNION ALL
           SELECT h.id, 'hold_' || h.release_reason, h.released_at, NULL, a.title, a.id, NULL
             FROM holds h JOIN editions e ON e.id = h.edition_id JOIN artworks a ON a.id = e.artwork_id
            WHERE h.contact_id = $1 AND h.released_at IS NOT NULL
           UNION ALL
           SELECT m.id, 'offer_' || m.kind || CASE WHEN m.from_gallery THEN '_ours' ELSE '' END, m.created_at,
                  o.currency || ' ' || to_char(m.amount_minor / 100.0, 'FM999999999999990.00') || coalesce(E'\n' || m.note, ''), a.title, a.id, u.display_name
             FROM offer_moves m JOIN offers o ON o.id = m.offer_id JOIN artworks a ON a.id = o.artwork_id LEFT JOIN users u ON u.id = m.user_id WHERE o.contact_id = $1
           UNION ALL
           SELECT i.id, i.kind, i.issued_at, i.number, NULL, NULL, NULL
             FROM invoices i WHERE i.status <> 'draft' AND i.contact_id IN (SELECT id FROM contacts WHERE id = $1 OR merged_into = $1)
           UNION ALL
           SELECT p.id, 'document', p.created_at, p.title, NULL, NULL, u.display_name
             FROM publications p JOIN users u ON u.id = p.created_by WHERE p.sent_to IS NOT NULL AND p.contact_id IN (SELECT id FROM contacts WHERE id = $1 OR merged_into = $1)
           UNION ALL
           SELECT m.id, m.kind, m.created_at, to_char(m.amount / 100.0, 'FM"₹"999999999999990.00') || ', ' || i.number, NULL, NULL, NULL
             FROM (SELECT id, 'payment' AS kind, created_at, amount_minor AS amount, invoice_id FROM payments WHERE status IN ('captured','refunded')
                   UNION ALL SELECT r.id, 'refund', r.created_at, r.amount_minor, p.invoice_id FROM refunds r JOIN payments p ON p.id = r.payment_id) m
             JOIN invoices i ON i.id = m.invoice_id WHERE i.contact_id IN (SELECT id FROM contacts WHERE id = $1 OR merged_into = $1)
         ) t ORDER BY at DESC, id DESC LIMIT 100`,
        [id],
      );
      return { entries: rows };
    });
  }

  create(actor: Actor, input: ContactInput) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.write");
      await checkAdvisor(tx, input.advisor_id);
      const id = uuidv7();
      await tx.query(
        `INSERT INTO contacts (id, tenant_id, full_name, email, phone, types, tags, interests, budget_band, advisor_id)
         VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, ...values(input)],
      );
      await audit(tx, "contact.create", "contact", id, input);
      return { id };
    });
  }

  update(actor: Actor, id: string, input: ContactInput) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.write");
      await this.write(tx, await find(tx, id, true), input);
      await audit(tx, "contact.update", "contact", id, input);
      return { id };
    });
  }

  log(actor: Actor, id: string, kind: (typeof ACTIVITY_KINDS)[number], body: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.write");
      if ((await find(tx, id, true)).merged_into) throw NOT_FOUND;
      const activity = uuidv7();
      await tx.query("INSERT INTO activities (id, tenant_id, contact_id, kind, body, created_by) VALUES ($1, app_tenant(), $2, $3, $4, app_user())", [
        activity,
        id,
        kind,
        body,
      ]);
      await audit(tx, "contact.log", "contact", id, { activity, kind });
      return { id: activity };
    });
  }

  /**
   * Folds `from` into `id`: its history moves over and `input` holds the fields the person chose. `from` stays
   * as a pointer, since its consent records may not change and its account may enquire again.
   */
  merge(actor: Actor, id: string, from: string, input: ContactInput) {
    if (id === from) throw new Problem(400, "invalid_request", "The request is not valid", "Choose two different contacts");
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.merge");
      await requirePermission(tx, "crm.contact.write");
      // Always lock in the same order, so two opposite merges cannot block each other.
      const [a, b] = [id, from].sort();
      const locked = new Map([[a, await find(tx, a!, true)], [b, await find(tx, b!, true)]]);
      const [kept, gone] = [locked.get(id), locked.get(from)];
      if (gone.merged_into) throw new Problem(409, "already_merged", "This contact is already merged");
      await this.write(tx, kept, input);
      await tx.query("UPDATE enquiries SET contact_id = $1 WHERE contact_id = $2", [id, from]);
      await tx.query("UPDATE activities SET contact_id = $1 WHERE contact_id = $2", [id, from]);
      await tx.query("UPDATE holds SET contact_id = $1 WHERE contact_id = $2", [id, from]);
      await tx.query("UPDATE offers SET contact_id = $1 WHERE contact_id = $2", [id, from]);
      await tx.query("UPDATE record_files SET contact_id = $1 WHERE contact_id = $2", [id, from]);
      await tx.query("UPDATE threads SET contact_id = $1 WHERE contact_id = $2", [id, from]);
      // On a waitlist twice: keep the earlier place.
      await tx.query(
        `DELETE FROM waitlist w USING waitlist o WHERE w.artwork_id = o.artwork_id AND w.contact_id IN ($1, $2) AND o.contact_id IN ($1, $2) AND w.id > o.id`,
        [id, from],
      );
      await tx.query("UPDATE waitlist SET contact_id = $1 WHERE contact_id = $2", [id, from]);
      // Issued documents never change, so they stay on the merged record, which points here.
      await tx.query("UPDATE invoices SET contact_id = $1 WHERE contact_id = $2 AND status = 'draft'", [id, from]);
      await tx.query("UPDATE consignments SET contact_id = $1 WHERE contact_id = $2 AND status = 'draft'", [id, from]);
      await tx.query("UPDATE contacts SET tax_id_enc = o.tax_id_enc FROM contacts o WHERE contacts.id = $1 AND o.id = $2 AND contacts.tax_id_enc IS NULL", [id, from]);
      await tx.query("UPDATE contacts SET merged_into = $1 WHERE id = $2 OR merged_into = $2", [id, from]);
      if (gone.user_id && !kept.user_id) {
        await tx.query("UPDATE contacts SET user_id = NULL WHERE id = $1", [from]);
        await tx.query("UPDATE contacts SET user_id = $2 WHERE id = $1", [id, gone.user_id]);
      }
      await audit(tx, "contact.merge", "contact", id, { from, before: kept, merged: gone, after: input });
      return { id };
    });
  }

  private async write(tx: Tx, current: { id: string; advisor_id: string | null; merged_into: string | null }, input: ContactInput) {
    if (current.merged_into) throw new Problem(409, "already_merged", "This contact was merged into another", "Edit that one instead");
    await checkAdvisor(tx, input.advisor_id, current.advisor_id);
    await tx.query(
      `UPDATE contacts SET full_name = $2, email = $3, phone = $4, types = $5, tags = $6, interests = $7, budget_band = $8, advisor_id = $9 WHERE id = $1`,
      [current.id, ...values(input)],
    );
  }
}
