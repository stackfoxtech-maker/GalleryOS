import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { createTransport, type Transporter } from "nodemailer";
import { Poller } from "../common/poller.js";
import { config } from "../config.js";
import { Db, type Tx } from "../db/db.service.js";
import { approvers, type Action } from "../approvals/actions.js";
import { invoiceLink } from "../sales/invoice-mail.service.js";
import { signingSeal } from "../consignments/document.js";
import { GRIEVANCES, reasonLabel, type GrievanceKind } from "../moderation/rules.js";
import { KINDS, type Kind } from "../publications/document.js";
import { sharingLink } from "../publications/publications.service.js";
import { chosen } from "./choices.js";
import { agreementAnswered, agreementCopy, agreementExpiring, agreementToSign, approvalAnswer, approvalRequest, claimDecided, enquiryEmail, galleryStatus, caseDecided, caseUrgent, consentWithdrawn, deletionAsked, documentSent, exportReady, grievanceAnswered, grievanceReceived, grievanceUrgent, holdEmail, invitationEmail, invoiceOverdue, invoiceToBuyer, listingDecided, messageEmail, offerEmail, newDeviceEmail, paymentLink, paymentReceived, secondFactorChanged, securityAlert, payoutDue, payoutPaid, reportAnswered, supportAsked, supportDecided, linkBroken, supportEmergency, verificationDecided, waitingEmail, workFree, type Email, type EnquiryDetails, type HoldDetails, type OfferDetails } from "./messages.js";

const POLL_MS = 5000;

interface OutboxEvent {
  event_id: string;
  /** null for the platform's own events, about a person or for its staff. */
  tenant_id: string | null;
  type: string;
  aggregate_id: string;
  attempts: number;
  data: { to?: string };
}

/**
 * Who hears about something: `responsible` when they are active staff who may do `key`. With nobody responsible,
 * everyone who may; if that person has left, those not limited to their own records.
 */
async function staff(tx: Tx, key: string, responsible: string | null): Promise<string[]> {
  const { rows } = await tx.query<{ id: string; email: string; wide: boolean }>(
    `SELECT u.id, u.email, bool_or(rp.scope NOT IN ('own','booth','self')) AS wide FROM memberships m JOIN users u ON u.id = m.user_id
       JOIN member_roles mr ON mr.membership_id = m.id JOIN role_permissions rp ON rp.role_id = mr.role_id
      WHERE m.tenant_id = app_tenant() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now())
        AND rp.permission_key = $1 AND rp.mode = 'allow' AND u.email IS NOT NULL AND u.deleted_at IS NULL
      GROUP BY u.id`,
    [key],
  );
  const person = rows.filter((r) => r.id === responsible);
  return (person.length ? person : rows.filter((r) => !responsible || r.wide)).map((r) => r.email);
}

async function hold(tx: Tx, id: string, ended: boolean): Promise<Email | null> {
  const { rows } = await tx.query<HoldDetails & { owner_id: string }>(
    `SELECT h.owner_id, a.id AS artwork_id, a.title AS artwork, c.full_name AS contact, upper(h.period) - interval '1 second' AS until,
            a.status = 'available' AS available,
            (SELECT CASE WHEN n.advisor_id IS NULL OR n.advisor_id = h.owner_id THEN n.full_name ELSE 'a collector of ' || u.display_name END
               FROM waitlist w JOIN contacts n ON n.id = w.contact_id LEFT JOIN users u ON u.id = n.advisor_id
              WHERE w.artwork_id = a.id ORDER BY w.id LIMIT 1) AS next -- the owner may not see another advisor's contacts
       FROM holds h JOIN editions e ON e.id = h.edition_id JOIN artworks a ON a.id = e.artwork_id JOIN contacts c ON c.id = h.contact_id
      WHERE h.id = $1 AND ($2 OR (h.released_at IS NULL AND upper(h.period) > now()))`,
    [id, ended],
  );
  const to = rows[0] ? await staff(tx, "sales.hold.write", rows[0].owner_id) : [];
  return rows[0] && to.length ? holdEmail(rows[0], ended, to, config.publicWebUrl) : null;
}

/** S-SAL-01 "auto release and notify waitlist": the first who waits, when they have an account and can open the work. */
async function waitlistFree(tx: Tx, id: string): Promise<Email | null> {
  const row = (
    await tx.query(
      `SELECT w.slug, w.title AS artwork, w.artist_name AS artist, w.gallery_name AS gallery, f.email
         FROM listed_works w, LATERAL (SELECT u.email, c.erasure_requested_at FROM waitlist q JOIN contacts c ON c.id = q.contact_id LEFT JOIN users u ON u.id = c.user_id AND u.deleted_at IS NULL
                                         WHERE q.artwork_id = w.id ORDER BY q.id LIMIT 1) f
        WHERE w.id = $1 AND w.status = 'available' AND f.email IS NOT NULL AND f.erasure_requested_at IS NULL`,
      [id],
    )
  ).rows[0];
  return row ? workFree(row, config.publicWebUrl) : null;
}

async function secondFactor(tx: Tx, user: string, added: boolean): Promise<Email | null> {
  const email = (await tx.query("SELECT email FROM users WHERE id = $1 AND deleted_at IS NULL", [user])).rows[0]?.email;
  return email ? secondFactorChanged(email, added, config.publicWebUrl) : null;
}

async function offer(tx: Tx, id: string, ended: boolean): Promise<Email | null> {
  const row = (
    await tx.query<OfferDetails & { owner_id: string }>(
      `SELECT o.id, o.owner_id, o.amount_minor, o.currency, o.from_gallery, o.expires_at - interval '1 second' AS until, a.title AS artwork, c.full_name AS contact
         FROM offers o JOIN artworks a ON a.id = o.artwork_id JOIN contacts c ON c.id = o.contact_id
        WHERE o.id = $1 AND o.status = CASE WHEN $2 THEN 'expired' ELSE 'open' END`,
      [id, ended],
    )
  ).rows[0];
  const to = row ? await staff(tx, "sales.offer.write", row.owner_id) : [];
  return row && to.length ? offerEmail(row, ended, to, config.publicWebUrl) : null;
}

async function agreementAnswer(tx: Tx, id: string): Promise<Email | null> {
  const row = (await tx.query("SELECT id, status, reference, party_name, signed_name, decline_reason, sent_by FROM consignments WHERE id = $1", [id])).rows[0];
  if (!row || !["signed", "declined"].includes(row.status)) return null;
  const to = await staff(tx, "consignment.agreement.write", row.sent_by);
  return to.length ? agreementAnswered(row, to, `${config.publicWebUrl}/app/consignments/${row.id}`) : null;
}

async function ticket(tx: Tx, id: string) {
  const row = (await tx.query("SELECT * FROM grievance_mail($1)", [id])).rows[0];
  return row && { ...row, kind: GRIEVANCES[row.kind as GrievanceKind].label };
}

async function supportGrant(tx: Tx, id: string) {
  return (
    await tx.query(
      `SELECT g.id, g.scopes, g.minutes, g.ticket, g.reason, g.starts_at, g.ends_at, g.revoked_at, u.display_name AS agent, u.email AS agent_email, t.name AS gallery
         FROM support_grants g JOIN users u ON u.id = g.agent_user_id JOIN tenants t ON t.id = g.tenant_id WHERE g.id = $1`,
      [id],
    )
  ).rows[0];
}

/** A document or a reminder, to the buyer. Answers go to who sent it, or to the buyer's advisor or whoever made the document. */
async function toBuyer(tx: Tx, id: string): Promise<Email | null> {
  const row = (
    await tx.query(
      `SELECT n.kind AS notice, i.id, i.kind, i.number, i.supplier_name AS gallery, i.buyer_name, i.total_minor, i.payment_details, c.email, coalesce(n.created_by, c.advisor_id, i.created_by) AS person,
              (SELECT min(due_on)::text FROM receivable_parts r WHERE r.invoice_id = i.id) AS due_on, (SELECT min(due_on) < (now() AT TIME ZONE 'Asia/Kolkata')::date FROM receivable_parts r WHERE r.invoice_id = i.id) AS late,
              (SELECT sum(owed_minor)::bigint FROM receivable_parts r WHERE r.invoice_id = i.id) AS owed_minor,
              (SELECT sum(owed_minor)::bigint FROM receivable_parts r WHERE r.invoice_id = i.id AND r.due_on <= greatest((now() AT TIME ZONE 'Asia/Kolkata')::date, (SELECT min(due_on) FROM receivable_parts f WHERE f.invoice_id = i.id))) AS now_minor,
              (SELECT url FROM payment_links l WHERE l.invoice_id = i.id AND l.status = 'open' AND l.expires_at > now()) AS pay_url
         FROM invoice_notices n JOIN invoices i ON i.id = n.invoice_id JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id)
        WHERE n.id = $1 AND c.email IS NOT NULL AND c.erasure_requested_at IS NULL`,
      [id],
    )
  ).rows[0];
  if (!row || (row.notice === "reminder" && !row.owed_minor)) return null; // paid meanwhile
  const [answers] = await staff(tx, "sales.invoice.draft", row.person);
  return invoiceToBuyer(row, invoiceLink(row.id), answers ? { name: row.gallery, address: answers } : undefined);
}

/** What each event sends; null when there is no longer anything to say. */
const EVENTS: Record<string, (tx: Tx, id: string) => Promise<Email | null>> = {
  async "invitation.sent"(tx, id) {
    const { rows } = await tx.query<{ email: string; gallery: string; role: string; expires_at: Date }>(
      `SELECT i.email, t.name AS gallery, r.name AS role, i.expires_at
         FROM invitations i JOIN tenants t ON t.id = i.tenant_id JOIN roles r ON r.id = i.role_id
        WHERE i.id = $1 AND i.status = 'pending' AND i.expires_at > now()`,
      [id],
    );
    return rows[0] ? invitationEmail(rows[0], config.publicWebUrl) : null;
  },

  "hold.expiring": (tx, id) => hold(tx, id, false),
  "hold.expired": (tx, id) => hold(tx, id, true),
  "waitlist.free": waitlistFree,
  "offer.expiring": (tx, id) => offer(tx, id, false),
  "offer.expired": (tx, id) => offer(tx, id, true),

  async "approval.requested"(tx, id) {
    const row = (
      await tx.query("SELECT p.action, p.summary, p.reason, p.requested_by, u.display_name AS by FROM approvals p JOIN users u ON u.id = p.requested_by WHERE p.id = $1 AND p.status = 'pending'", [id])
    ).rows[0];
    if (!row) return null;
    const people = (await approvers(tx, row.action as Action)).filter((a) => a.email);
    const others = people.filter((a) => a.id !== row.requested_by);
    const to = (others.length ? others : people).map((a) => a.email!);
    return to.length ? approvalRequest(row, to, config.publicWebUrl) : null;
  },
  async "approval.decided"(tx, id) {
    const row = (
      await tx.query(
        `SELECT p.summary, p.status, p.decision_note AS note, r.email, d.display_name AS by FROM approvals p JOIN users r ON r.id = p.requested_by JOIN users d ON d.id = p.decided_by
          WHERE p.id = $1`,
        [id],
      )
    ).rows[0];
    return row?.email ? approvalAnswer(row, [row.email], config.publicWebUrl) : null;
  },

  async "consignment.sent"(tx, id) {
    const row = (
      await tx.query("SELECT c.id, c.version, c.reference, c.party_name, c.party_email, t.name AS gallery FROM consignments c JOIN tenants t ON t.id = c.tenant_id WHERE c.id = $1 AND c.status = 'sent'", [id])
    ).rows[0];
    return row?.party_email ? agreementToSign(row, `${config.publicWebUrl}/sign/${row.id}/${signingSeal(config.fieldKey, row.id, row.version)}`) : null;
  },
  /** Apart from the gallery's notice, so neither side sees the other's addresses. */
  async "consignment.copy"(tx, id) {
    const row = (await tx.query("SELECT id, version, reference, party_name, party_email FROM consignments WHERE id = $1 AND signed_at IS NOT NULL", [id])).rows[0];
    return row?.party_email ? agreementCopy(row, `${config.publicWebUrl}/sign/${row.id}/${signingSeal(config.fieldKey, row.id, row.version)}`) : null;
  },
  /** To the person who sent it, or whoever may write agreements when they have left. */
  "consignment.signed": agreementAnswer,
  "consignment.declined": agreementAnswer,
  async "consignment.expiring"(tx, id) {
    const row = (await tx.query("SELECT id, reference, party_name, ends_on::text AS ends_on FROM consignments WHERE id = $1 AND status = 'signed'", [id])).rows[0];
    const to = row ? await staff(tx, "consignment.agreement.write", null) : [];
    return to.length ? agreementExpiring(row, to, config.publicWebUrl) : null;
  },

  /** From the person who sent it, who also gets the answer. */
  async "publication.sent"(tx, id) {
    const row = (
      await tx.query(
        `SELECT p.id, p.kind, p.title, p.sent_to, p.link_until, c.full_name AS name, t.name AS gallery, u.display_name AS by, u.email AS by_email
           FROM publications p JOIN contacts c ON c.id = p.contact_id JOIN tenants t ON t.id = p.tenant_id JOIN users u ON u.id = p.created_by
          WHERE p.id = $1 AND p.withdrawn_at IS NULL AND c.erasure_requested_at IS NULL`,
        [id],
      )
    ).rows[0];
    return row ? documentSent({ ...row, kind: KINDS[row.kind as Kind].toLowerCase() }, sharingLink(id), row.by_email ? { name: row.by, address: row.by_email } : undefined) : null;
  },

  async "payout.due"(tx, id) {
    const row = (
      await tx.query(
        `SELECT s.payee_id, coalesce(a.name, c.full_name) AS name, sum(s.amount_minor)::bigint AS due_minor, min(s.pay_by)::text AS pay_by
           FROM consigned_sales s LEFT JOIN artists a ON a.id = s.payee_id LEFT JOIN contacts c ON c.id = s.payee_id WHERE s.payee_id = $1 AND s.state = 'due' GROUP BY 1, 2`,
        [id],
      )
    ).rows[0];
    const to = row ? await staff(tx, "finance.payout.prepare", null) : [];
    return to.length ? payoutDue(row, to, config.publicWebUrl) : null;
  },
  /** To the payee; their answer goes to the person who prepared it. */
  async "payout.paid"(tx, id) {
    const row = (
      await tx.query("SELECT p.*, p.paid_on::text AS paid_on, u.display_name AS by, u.email AS by_email FROM payouts p JOIN users u ON u.id = p.prepared_by WHERE p.id = $1 AND p.status = 'paid'", [id])
    ).rows[0];
    if (!row?.payee_email) return null;
    const items = (await tx.query("SELECT description, invoice, amount_minor FROM payout_items WHERE payout_id = $1 ORDER BY position", [id])).rows;
    return payoutPaid(row, items, row.by_email ? { name: row.by, address: row.by_email } : undefined);
  },

  /** Only to the one who can download it. */
  async "export.ready"(tx, id) {
    const row = (await tx.query("SELECT t.name AS gallery, e.expires_at, u.email FROM exports e JOIN tenants t ON t.id = e.tenant_id JOIN users u ON u.id = e.requested_by WHERE e.id = $1 AND e.expires_at > now() AND u.deleted_at IS NULL", [id])).rows[0];
    return row?.email ? exportReady(row, [row.email], config.publicWebUrl) : null;
  },

  "invoice.copy": toBuyer,
  "invoice.reminder": toBuyer,
  /** To the buyer's advisor, or everyone who takes payments. */
  async "invoice.overdue"(tx, id) {
    const row = (
      await tx.query(
        `SELECT i.id, i.number, i.buyer_name, n.due_on::text, c.advisor_id, coalesce((SELECT remind_buyers FROM tax_settings), false) AND c.email IS NOT NULL AND NOT EXISTS (SELECT 1 FROM invoice_quiet q WHERE q.invoice_id = i.id) AS reminding,
                (SELECT sum(r.owed_minor)::bigint FROM receivable_parts r WHERE r.invoice_id = i.id AND r.due_on <= n.due_on) AS owed_minor
           FROM invoice_notices n JOIN invoices i ON i.id = n.invoice_id JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) WHERE n.id = $1`,
        [id],
      )
    ).rows[0];
    const to = row?.owed_minor ? await staff(tx, "finance.payment.record", row.advisor_id) : [];
    return to.length ? invoiceOverdue(row, to, config.publicWebUrl) : null;
  },
  async "payment_link.sent"(tx, id) {
    const row = (
      await tx.query(
        `SELECT l.url, l.amount_minor, l.expires_at, i.number, i.supplier_name AS gallery, i.buyer_name, c.email, u.display_name AS by, u.email AS by_email
           FROM payment_links l JOIN invoices i ON i.id = l.invoice_id JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) JOIN users u ON u.id = l.created_by
          WHERE l.id = $1 AND l.status = 'open'`,
        [id],
      )
    ).rows[0];
    return row?.email ? paymentLink(row, row.by_email ? { name: row.by, address: row.by_email } : undefined) : null;
  },
  /** To the buyer's advisor, or everyone who takes payments. */
  async "payment.received"(tx, id) {
    const row = (
      await tx.query(
        `SELECT p.id, p.amount_minor, i.buyer_name, i.number, i.total_minor - invoice_paid(i.id) AS owed_minor, i.status = 'cancelled' AS cancelled, c.advisor_id
           FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) WHERE p.id = $1`,
        [id],
      )
    ).rows[0];
    const to = row ? await staff(tx, "finance.payment.record", row.advisor_id) : [];
    return to.length ? paymentReceived(row, to, config.publicWebUrl) : null;
  },

  /** From platform staff: a listing or the documents were decided on, or the gallery was suspended or restored. */
  async "profile.decided"(tx, id) {
    const row = (await tx.query("SELECT name, slug, state, review_note AS note FROM gallery_profiles WHERE id = $1", [id])).rows[0];
    const to = row ? await staff(tx, "presence.profile.write", null) : [];
    return to.length ? listingDecided(row, to, config.publicWebUrl) : null;
  },
  async "verification.decided"(tx, id) {
    const row = (await tx.query("SELECT level, status, answer AS note FROM verification_requests WHERE id = $1 AND status IN ('approved','rejected','more_info')", [id])).rows[0];
    const to = row ? await staff(tx, "settings.org.write", null) : [];
    return to.length ? verificationDecided(row, to, config.publicWebUrl) : null;
  },
  async "claim.decided"(tx, id) {
    const row = (await tx.query("SELECT c.status, c.answer AS note, l.name, l.slug FROM listing_claims c CROSS JOIN LATERAL claim_name(c.profile_id) l WHERE c.id = $1", [id])).rows[0];
    const to = row ? await staff(tx, "settings.org.write", null) : [];
    return to.length ? claimDecided(row, to, config.publicWebUrl) : null;
  },
  async "tenant.status"(tx, id) {
    const row = (await tx.query("SELECT name, status = 'suspended' AS suspended, status_reason AS reason FROM tenants WHERE id = $1", [id])).rows[0];
    const to = row ? await staff(tx, "settings.org.write", null) : [];
    return to.length ? galleryStatus(row, to, config.publicWebUrl) : null;
  },

  /** §6.9: to who can let support in, then the answer to the agent. An emergency is told to the owners at once. */
  async "support.requested"(tx, id) {
    const row = await supportGrant(tx, id);
    const to = row && !row.starts_at && !row.revoked_at ? await staff(tx, "settings.access.manage", null) : [];
    return to.length ? supportAsked(row, to, config.publicWebUrl) : null;
  },
  async "support.emergency"(tx, id) {
    const row = await supportGrant(tx, id);
    const to = row ? await staff(tx, "settings.access.manage", null) : [];
    return to.length ? supportEmergency(row, to, config.publicWebUrl) : null;
  },
  async "support.decided"(tx, id) {
    const row = await supportGrant(tx, id);
    return row?.agent_email ? supportDecided(row, [row.agent_email], config.publicWebUrl) : null;
  },

  /** To the person who added a link that stopped working. */
  async "link.broken"(tx, id) {
    const row = (await tx.query(`SELECT l.title, l.url, l.health, l.added_by, coalesce(a.title, r.name, s.title) AS about,
                CASE l.subject_type WHEN 'artwork' THEN 'inventory/' WHEN 'artist' THEN 'artists/' ELSE 'shows/' END || l.subject_id AS page
           FROM media_links l LEFT JOIN artworks a ON l.subject_type = 'artwork' AND a.id = l.subject_id LEFT JOIN artists r ON l.subject_type = 'artist' AND r.id = l.subject_id
           LEFT JOIN exhibitions s ON l.subject_type = 'show' AND s.id = l.subject_id WHERE l.id = $1 AND l.health <> 'ok'`, [id])).rows[0];
    const to = row ? await staff(tx, "inventory.link.write", row.added_by) : [];
    return to.length ? linkBroken(row, to, config.publicWebUrl) : null;
  },

  /** To the platform's staff who moderate: a legal clock started, or a deadline is close. shortcut: by email; add a phone call when there is a provider. */
  async "moderation.urgent"(tx, id) {
    const row = (await tx.query("SELECT * FROM case_mail($1)", [id])).rows[0];
    return row && ["open", "appealed"].includes(row.status) && row.team.length ? caseUrgent(row, row.team, config.publicWebUrl) : null;
  },
  /** To the author of a comment, or the people who publish for the gallery. */
  async "moderation.decided"(tx, id) {
    const row = (await tx.query("SELECT * FROM case_mail($1)", [id])).rows[0];
    const to = row?.author_email ? [row.author_email] : await staff(tx, "marketing.post.publish", null);
    return row?.outcome && to.length ? caseDecided({ ...row, reason: reasonLabel(row.reason) }, to, config.publicWebUrl) : null;
  },
  async "moderation.reported"(tx, id) {
    const row = (await tx.query("SELECT * FROM report_mail($1)", [id])).rows[0];
    return row ? reportAnswered(row, [row.email]) : null;
  },

  /** "Every ticket gets an acknowledgement" (S-PUB-23). */
  async "grievance.received"(tx, id) {
    const row = await ticket(tx, id);
    return row?.email ? grievanceReceived(row, [row.email], config.publicWebUrl) : null;
  },
  async "grievance.answered"(tx, id) {
    const row = await ticket(tx, id);
    return row?.email && row.answer ? grievanceAnswered(row, [row.email], config.publicWebUrl) : null;
  },
  async "grievance.urgent"(tx, id) {
    const row = await ticket(tx, id);
    return row && row.status !== "resolved" && row.team.length ? grievanceUrgent(row, row.team, config.publicWebUrl) : null;
  },

  /** To the owners and the person who signed in. */
  async "session.new_device"(tx, id) {
    const row = (
      await tx.query("SELECT l.at, l.diff->>'device' AS device, u.display_name AS person, u.email, t.name AS gallery FROM audit_log l JOIN users u ON u.id = l.actor_id JOIN tenants t ON t.id = l.tenant_id WHERE l.entity_id = $1 AND l.action = 'session.start' AND l.tenant_id = app_tenant()", [id])
    ).rows[0];
    if (!row) return null;
    const to = [...new Set([...(await staff(tx, "audit.log.read", null)), row.email].filter(Boolean))];
    return newDeviceEmail(row, to, config.publicWebUrl);
  },

  /** To the owners: everything of one kind since the entry that started it. */
  async "security.alert"(tx, id) {
    const { rows } = await tx.query(
      `SELECT t.name AS gallery, alert_kind(f.action) AS kind, f.at, coalesce(u.display_name, 'Gallery OS') AS person, count(*)::int AS n
         FROM audit_log f JOIN tenants t ON t.id = f.tenant_id JOIN audit_log l ON l.tenant_id = f.tenant_id AND l.at >= f.at AND alert_kind(l.action) = alert_kind(f.action)
         LEFT JOIN users u ON u.id = l.actor_id WHERE f.id = $1 GROUP BY t.name, f.action, f.at, u.id, u.display_name ORDER BY n DESC, person`,
      [id],
    );
    return rows[0] ? securityAlert(rows[0], rows, await staff(tx, "audit.log.read", null), config.publicWebUrl) : null;
  },

  /** To the contact's advisor, or everyone who can answer when they have none. */
  async "enquiry.received"(tx, id) {
    const { rows } = await tx.query<EnquiryDetails & { advisor_id: string | null }>(
      `SELECT e.id, e.message, c.advisor_id, coalesce(e.sender_name, c.full_name) AS name, coalesce(e.sender_email, c.email) AS email,
              coalesce(e.sender_phone, c.phone) AS phone, a.title AS artwork,
              (SELECT count(*)::int - 1 FROM enquiries o WHERE o.message_id = e.message_id) AS more
         FROM enquiries e JOIN contacts c ON c.id = e.contact_id LEFT JOIN artworks a ON a.id = e.artwork_id
        WHERE e.id = $1`,
      [id],
    );
    const to = rows[0] ? await staff(tx, "crm.contact.write", rows[0].advisor_id) : [];
    return rows[0] && to.length ? enquiryEmail(rows[0], to, config.publicWebUrl) : null;
  },
  /** The next message of a conversation, to the contact's advisor or everyone who can answer. */
  async "message.received"(tx, id) {
    const row = (await tx.query("SELECT * FROM message_mail($1)", [id])).rows[0];
    const to = row ? await staff(tx, "crm.contact.write", row.advisor_id) : [];
    return to.length ? messageEmail({ ...row, from: row.person }, to, `${config.publicWebUrl}/app/inbox/${row.enquiry_id}`) : null;
  },
  /** The gallery's answer, to the collector. */
  async "message.sent"(tx, id) {
    const row = (await tx.query("SELECT * FROM message_mail($1)", [id])).rows[0];
    return row?.person_email ? messageEmail({ ...row, from: row.gallery }, [row.person_email], `${config.publicWebUrl}/me/messages/${row.thread_id}`) : null;
  },
  /** S-CRM-03 "escalate to manager": to those who see everyone's contacts. */
  async "thread.waiting"(tx, id) {
    const row = (
      await tx.query(
        `SELECT c.full_name AS person, u.display_name AS advisor, t.waiting_since AS since, (SELECT e.id FROM enquiries e JOIN messages m ON m.id = e.message_id WHERE m.thread_id = t.id ORDER BY e.created_at DESC, e.id LIMIT 1) AS enquiry_id
           FROM threads t JOIN contacts c ON c.id = t.contact_id LEFT JOIN users u ON u.id = c.advisor_id WHERE t.id = $1 AND t.waiting_since IS NOT NULL`,
        [id],
      )
    ).rows[0];
    const to = row ? await staff(tx, "crm.contact.write", "nobody in particular") : [];
    return to.length ? waitingEmail(row, to, `${config.publicWebUrl}/app/inbox/${row.enquiry_id}`) : null;
  },
  async "consent.withdrawn"(tx, id) {
    const row = (
      await tx.query(
        `SELECT s.purpose, c.full_name AS name, c.email, c.phone, c.advisor_id, c.id AS contact_id, (SELECT what FROM erasure_state(c.id)) AS kept
           FROM consents s JOIN contacts p ON p.id = s.contact_id JOIN contacts c ON c.id = coalesce(p.merged_into, p.id) WHERE s.id = $1 AND c.erased_at IS NULL`,
        [id],
      )
    ).rows[0];
    const to = row ? await staff(tx, "crm.contact.write", row.advisor_id) : [];
    return to.length ? consentWithdrawn(row, to, `${config.publicWebUrl}/app/contacts/${row.contact_id}`) : null;
  },
  "account.factor_added": (tx, id) => secondFactor(tx, id, true),
  "account.factor_removed": (tx, id) => secondFactor(tx, id, false),
  async "account.deletion"(tx, id) {
    const row = (await tx.query("SELECT * FROM deletion_mail($1)", [id])).rows[0];
    return row ? deletionAsked(row.email, row.due_at, config.publicWebUrl) : null;
  },
};

/**
 * Sends the outbox's emails (§12.9). An event may be sent twice if the API dies between sending and closing it.
 * shortcut: polls inside the API; move it to the bible's worker service when jobs slow requests down.
 */
@Injectable()
export class EmailService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(EmailService.name);
  private transport?: Transporter;
  private readonly poller = new Poller(this.log, () => this.drain(), POLL_MS);

  constructor(private readonly db: Db) {}

  onApplicationBootstrap() {
    if (!config.email) return this.log.warn("SMTP_URL is not set: emails wait in the outbox");
    // Together well under claim_outbox's one-minute first lease, or an event could be sent twice.
    this.transport = createTransport({ url: config.email.smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
    this.poller.start();
  }

  async onModuleDestroy() {
    await this.poller.stop();
    this.transport?.close();
  }

  private async drain() {
    while (!this.poller.stopped) {
      const event = await this.db.tx({}, async (tx) =>
        (await tx.query<OutboxEvent>("SELECT * FROM claim_outbox($1)", [Object.keys(EVENTS)])).rows[0],
      );
      if (!event) return;
      let error: string | null = null;
      try {
        const email = await this.db.tx({ tenantId: event.tenant_id ?? undefined }, async (tx) =>
          chosen(tx, event, await EVENTS[event.type]!(tx, event.aggregate_id), { key: config.fieldKey, webUrl: config.publicWebUrl }),
        );
        if (email) await this.transport!.sendMail({ from: config.email!.from, ...email });
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        this.log.error(`${event.type} ${event.event_id}, try ${event.attempts}: ${error}`);
      }
      await this.db.tx({}, (tx) => tx.query("SELECT finish_outbox($1, $2)", [event.event_id, error]));
    }
  }
}
