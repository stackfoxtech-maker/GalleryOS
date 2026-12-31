import { Injectable } from "@nestjs/common";
import { hasPermission, requirePermission } from "../access/access.js";
import { requireFresh } from "../auth/fresh.js";
import { toCsv } from "../common/csv.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";

/** What the log can be narrowed to, as patterns of its action names. */
export const TOPICS = {
  prices: ["artwork.price", "edition.price"],
  access: ["member.%", "invitation.%", "support.%"],
  sign_ins: ["session.%"],
  exports: ["export.%"],
  approvals: ["approval.%"],
  inventory: ["artwork.%", "artist.%", "edition.%", "media.%", "import.%"],
  people: ["contact.%", "enquiry.%", "waitlist.%"],
  sales: ["hold.%", "invoice.%", "payment.%"],
  payouts: ["payout.%", "integration.%"],
  consignments: ["consignment.%", "challan.%", "movement.%"],
  settings: ["tenant.%", "location.%", "tax_%"],
} as const;
export type Topic = keyof typeof TOPICS;
/** What owners can hear about by email; alert_kind() in the database says which entries belong to each. */
export const ALERTS = ["bank", "access", "exports", "prices"] as const;

export interface AuditFilter {
  topic: Topic | null;
  person: string | null;
  from: string | null; // YYYY-MM-DD in India
  to: string | null;
}

const PAGE = 50;
const MAX_CSV = 10_000;

/**
 * S-SET-06: who did what, and which devices are signed in.
 * shortcut: no IP allow list (R3).
 */
@Injectable()
export class SecurityService {
  constructor(private readonly db: Db) {}

  /** One's own sessions; for who manages access, also everybody else's in the gallery. */
  sessions(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      const { rows } = await tx.query(
        `SELECT s.id, s.device, s.created_at, s.last_seen, u.display_name AS person, s.user_id = app_user() AS mine, s.id = $1 AS current
           FROM visible_sessions() s JOIN users u ON u.id = s.user_id WHERE s.user_id = app_user() OR $2
          ORDER BY s.user_id <> app_user(), s.last_seen DESC, s.id LIMIT 200`,
        [actor.sessionId ?? null, await hasPermission(tx, "settings.access.manage")],
      );
      return { sessions: rows };
    });
  }

  end(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const found = (await tx.query<{ user_id: string; device: string; mine: boolean }>("SELECT user_id, device, user_id = app_user() AS mine FROM visible_sessions() WHERE id = $1", [id])).rows[0];
      if (!found || !(found.mine || (await hasPermission(tx, "settings.access.manage")))) throw new Problem(404, "not_found", "Not found");
      await tx.query("SELECT end_session($1)", [id]);
      await audit(tx, "session.end", "session", id, { user_id: found.user_id, device: found.device });
      return { id };
    });
  }

  log(actor: Actor, filter: AuditFilter, before: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "audit.log.read");
      const rows = await this.entries(tx, filter, before, PAGE + 1);
      const people = await tx.query("SELECT u.id, u.display_name FROM users u WHERE u.id IN (SELECT user_id FROM memberships) ORDER BY u.display_name, u.id");
      const alerts = (await tx.query("SELECT alerts FROM data_rules")).rows[0]?.alerts ?? ["bank"];
      return { alerts, entries: rows.slice(0, PAGE), next: rows.length > PAGE ? rows[PAGE - 1]!.id : null, people: people.rows };
    });
  }

  /** The change is itself logged and always emailed, so nobody can quietly turn the alerts off. */
  setAlerts(actor: Actor, alerts: string[]) {
    requireFresh(actor);
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "audit.log.read");
      await tx.query("INSERT INTO data_rules (tenant_id, alerts) VALUES (app_tenant(), $1) ON CONFLICT (tenant_id) DO UPDATE SET alerts = excluded.alerts", [alerts]);
      await audit(tx, "tenant.alerts", "tenant", actor.tenantId!, { alerts });
      return { alerts };
    });
  }

  csv(actor: Actor, filter: AuditFilter): Promise<string> {
    requireFresh(actor);
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "audit.log.read");
      const rows = await this.entries(tx, filter, null, MAX_CSV);
      await audit(tx, "export.audit_log", "export", uuidv7(), { ...filter, rows: rows.length });
      return toCsv([["When", "Who", "Action", "About", "Id", "Details"], ...rows.map((r) => [r.at, r.person ?? "Gallery OS", r.action, r.about, r.entity_id, r.diff])]);
    });
  }

  /** The newest `limit` entries. */
  async entries(tx: Tx, f: AuditFilter, before: string | null, limit: number) {
    const { rows } = await tx.query(
      `SELECT l.id, l.at, l.action, l.entity, l.entity_id, l.diff,
              coalesce(u.display_name, CASE WHEN l.action IN ('consignment.sign','consignment.decline') THEN g.party_name END) AS person, -- they sign by link, without an account
              coalesce(a.title, r.name, c.full_name, i.number, p.receipt_number, who.display_name, v.email, g.reference, d.number, o.number, b.holder_name, w.name) AS about
         FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id
         LEFT JOIN artworks a ON l.entity = 'artwork' AND a.id = l.entity_id
         LEFT JOIN artists r ON l.entity = 'artist' AND r.id = l.entity_id
         LEFT JOIN contacts c ON l.entity = 'contact' AND c.id = l.entity_id
         LEFT JOIN invoices i ON l.entity = 'invoice' AND i.id = l.entity_id
         LEFT JOIN payments p ON l.entity = 'payment' AND p.id = l.entity_id
         LEFT JOIN memberships m ON l.entity = 'membership' AND m.id = l.entity_id LEFT JOIN users who ON who.id = m.user_id
         LEFT JOIN consignments g ON l.entity = 'consignment' AND g.id = l.entity_id
         LEFT JOIN challans d ON l.entity = 'challan' AND d.id = l.entity_id
         LEFT JOIN payouts o ON l.entity = 'payout' AND o.id = l.entity_id
         LEFT JOIN payout_accounts b ON l.entity = 'payout_account' AND b.id = l.entity_id
         LEFT JOIN tenants w ON l.entity = 'tenant' AND w.id = l.entity_id
         LEFT JOIN invitations v ON l.entity = 'invitation' AND v.id = l.entity_id
        WHERE l.tenant_id = app_tenant() AND ($1::text[] IS NULL OR l.action LIKE ANY ($1)) AND ($2::uuid IS NULL OR l.actor_id = $2)
          AND ($3::date IS NULL OR l.at >= $3::date::timestamp AT TIME ZONE 'Asia/Kolkata')
          AND ($4::date IS NULL OR l.at < ($4::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
          AND ($5::uuid IS NULL OR (l.at, l.id) < (SELECT b.at, b.id FROM audit_log b WHERE b.id = $5))
        ORDER BY l.at DESC, l.id DESC LIMIT $6`,
      [f.topic ? TOPICS[f.topic] : null, f.person, f.from, f.to, before, limit],
    );
    return rows;
  }
}
