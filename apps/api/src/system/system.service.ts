import { Injectable } from "@nestjs/common";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type StaffRole, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { FLAGS, type Flag } from "./flags.js";

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const PAGE = 50;

/** What the log can be narrowed to: how its action names start. */
export const TOPICS = ["tenant", "verification", "listing", "moderation", "grievance", "support", "home", "flag", "reference", "staff", "account"] as const;
export type Topic = (typeof TOPICS)[number];
export const LIMITS = ["cash_receipt_limit", "pan_required_above", "resale_share_above", "b2cl_above"] as const;

export interface FlagChange {
  flag: Flag;
  tenantId: string | null;
  value: string;
  note: string;
}
export interface Proposal {
  kind: "legal_limit" | "tax_rate" | "art_treasure";
  key: string;
  name: string | null;
  value: number;
  effective_from: string;
  source: string;
}
export interface AuditFilter {
  topic: Topic | null;
  person: string | null;
  gallery: string | null;
  from: string | null; // YYYY-MM-DD in India
  to: string | null;
}

/** S-ADM-10: switches, reference data, the platform's audit log and its staff. For platform admins. */
@Injectable()
export class SystemService {
  constructor(private readonly db: Db) {}

  private read<T>(actor: Actor, fn: (tx: Tx) => Promise<T>) {
    return this.db.platform(actor, ["PSA"], fn);
  }
  private change<T>(actor: Actor, fn: (tx: Tx) => Promise<T>) {
    requireFresh(actor);
    return this.db.platform(actor, ["PSA"], fn);
  }

  // --- switches ----------------------------------------------------------------------------------------------------

  flags(actor: Actor) {
    return this.read(actor, async (tx) => {
      const rows = (await tx.query("SELECT f.flag, f.tenant_id, t.name AS gallery, f.value, f.note, f.changed_at FROM feature_flags f LEFT JOIN tenants t ON t.id = f.tenant_id ORDER BY t.name, t.id")).rows;
      const history = (
        await tx.query(
          `SELECT l.id, l.at, platform_name(l.actor_id) AS by, l.diff->>'flag' AS flag, l.diff->>'tenant_id' AS tenant_id, t.name AS gallery, l.diff->>'from' AS "from", l.diff->>'to' AS "to", l.diff->>'note' AS note
             FROM audit_log l LEFT JOIN tenants t ON t.id = (l.diff->>'tenant_id')::uuid WHERE l.tenant_id IS NULL AND l.action = 'flag.set' ORDER BY l.at DESC, l.id DESC LIMIT 50`,
        )
      ).rows;
      return {
        flags: Object.entries(FLAGS).map(([flag, about]) => ({
          flag,
          ...about,
          value: rows.find((r) => r.flag === flag && !r.tenant_id)?.value ?? "on",
          galleries: rows.filter((r) => r.flag === flag && r.tenant_id && r.value !== "default").map(({ tenant_id, gallery, value, note }) => ({ tenant_id, gallery, value, note })),
        })),
        history,
      };
    });
  }

  /** The log keeps what it was before, so every change can be put back. */
  setFlag(actor: Actor, c: FlagChange) {
    return this.change(actor, async (tx) => {
      if (c.tenantId && !(await tx.query("SELECT 1 FROM tenants WHERE id = $1", [c.tenantId])).rowCount) throw NOT_FOUND;
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('feature_flags', 0))");
      const before = (await tx.query("SELECT value FROM feature_flags WHERE flag = $1 AND tenant_id IS NOT DISTINCT FROM $2", [c.flag, c.tenantId])).rows[0]?.value ?? (c.tenantId ? "default" : "on");
      if (before === c.value) throw new Problem(409, "no_change", "It is set to that already");
      const { id } = (
        await tx.query(
          `INSERT INTO feature_flags (flag, tenant_id, value, note, changed_by) VALUES ($1, $2, $3, $4, app_user())
           ON CONFLICT (flag, tenant_id) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note, changed_by = EXCLUDED.changed_by, changed_at = now() RETURNING id`,
          [c.flag, c.tenantId, c.value, c.note],
        )
      ).rows[0];
      await audit(tx, "flag.set", "flag", id, { flag: c.flag, tenant_id: c.tenantId, from: before, to: c.value, note: c.note });
      return { id };
    });
  }

  // --- reference data ------------------------------------------------------------------------------------------------

  reference(actor: Actor) {
    return this.read(actor, async (tx) => ({
      limits: (await tx.query("SELECT code, value_minor, source, effective_from::text, effective_from > (now() AT TIME ZONE 'Asia/Kolkata')::date AS future FROM legal_limits ORDER BY code, effective_from DESC")).rows,
      rates: (await tx.query("SELECT hsn, description, rate_bps, effective_from::text, effective_from > (now() AT TIME ZONE 'Asia/Kolkata')::date AS future FROM tax_rates WHERE tenant_id IS NULL ORDER BY hsn, effective_from DESC")).rows,
      treasures: (await tx.query("SELECT name, listed, source, effective_from::text, effective_from > (now() AT TIME ZONE 'Asia/Kolkata')::date AS future FROM art_treasure_artists ORDER BY key, effective_from DESC")).rows,
      changes: (
        await tx.query(
          `SELECT id, kind, key, name, value, effective_from::text, source, state, platform_name(proposed_by) AS proposed_by, proposed_by = app_user() AS mine, proposed_at, platform_name(decided_by) AS decided_by, decided_at
             FROM reference_changes ORDER BY state <> 'draft', proposed_at DESC LIMIT 50`,
        )
      ).rows,
    }));
  }

  propose(actor: Actor, p: Proposal) {
    return this.change(actor, async (tx) => {
      const id = uuidv7();
      const { rowCount } = await tx.query(
        "INSERT INTO reference_changes (id, kind, key, name, value, effective_from, source, proposed_by) VALUES ($1, $2, $3, $4, $5, $6, $7, app_user()) ON CONFLICT DO NOTHING",
        [id, p.kind, p.key, p.name, p.value, p.effective_from, p.source],
      );
      if (!rowCount) throw new Problem(409, "waiting_already", "A change of this for the same day is waiting already");
      await audit(tx, "reference.propose", "reference_change", id, p);
      return { id };
    });
  }

  /** "A reference data change is reviewed by a second person." Saying no to one's own is taking it back. */
  decide(actor: Actor, id: string, approve: boolean) {
    return this.change(actor, async (tx) => {
      const { outcome } = (await tx.query<{ outcome: string }>("SELECT decide_reference_change($1, $2) AS outcome", [id, approve])).rows[0]!;
      const refused: Record<string, Problem> = {
        not_found: NOT_FOUND,
        decided: new Problem(409, "decided", "This change is decided already"),
        second_person: new Problem(409, "second_person", "Someone else has to approve this"),
        past: new Problem(409, "past", "It would start in the past", "Propose it again from today or later: what was issued before keeps its rules"),
        in_force: new Problem(409, "in_force", "Something is in force from that very day", "Propose it from a later day"),
      };
      if (refused[outcome]) throw refused[outcome];
      await audit(tx, `reference.${outcome}`, "reference_change", id);
      return { id, state: outcome };
    });
  }

  // --- the log ---------------------------------------------------------------------------------------------------------

  /** What staff did. What a gallery's people do is in that gallery's own log, which staff cannot read. */
  log(actor: Actor, f: AuditFilter, before: string | null) {
    return this.read(actor, async (tx) => {
      const { rows } = await tx.query(
        `SELECT l.id, l.at, l.action, l.entity, l.entity_id, l.diff, platform_name(l.actor_id) AS person, t.name AS gallery
           FROM audit_log l LEFT JOIN tenants t ON t.id = CASE WHEN l.entity = 'tenant' THEN l.entity_id ELSE (l.diff->>'tenant_id')::uuid END
          WHERE l.tenant_id IS NULL AND ($1::text IS NULL OR l.action LIKE $1 || '.%') AND ($2::uuid IS NULL OR l.actor_id = $2) AND ($3::text IS NULL OR position(lower($3) IN lower(t.name)) > 0)
            AND ($4::date IS NULL OR l.at >= $4::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND ($5::date IS NULL OR l.at < ($5::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
            AND ($6::uuid IS NULL OR (l.at, l.id) < (SELECT b.at, b.id FROM audit_log b WHERE b.id = $6))
          ORDER BY l.at DESC, l.id DESC LIMIT $7`,
        [f.topic, f.person, f.gallery, f.from, f.to, before, PAGE + 1],
      );
      const people = (await tx.query("SELECT user_id AS id, min(name) AS name FROM platform_people() GROUP BY 1 ORDER BY 2")).rows;
      return { entries: rows.slice(0, PAGE), next: rows.length > PAGE ? rows[PAGE - 1]!.id : null, people };
    });
  }

  // --- staff --------------------------------------------------------------------------------------------------------------

  people(actor: Actor) {
    return this.read(actor, async (tx) => ({ people: (await tx.query("SELECT *, user_id = app_user() AS me FROM platform_people()")).rows }));
  }

  addRole(actor: Actor, email: string, role: StaffRole) {
    return this.change(actor, async (tx) => {
      const { id } = (await tx.query<{ id: string | null }>("SELECT platform_find($1) AS id", [email])).rows[0]!;
      if (!id) throw new Problem(404, "no_account", "Nobody has signed in with this address", "Ask them to sign in once, then add them");
      const { rowCount } = await tx.query(
        `INSERT INTO platform_staff (user_id, role, granted_by) VALUES ($1, $2, app_user())
         ON CONFLICT (user_id, role) DO UPDATE SET revoked_at = NULL, granted_by = EXCLUDED.granted_by, created_at = now() WHERE platform_staff.revoked_at IS NOT NULL`,
        [id, role],
      );
      if (!rowCount) throw new Problem(409, "no_change", "They have this role already");
      await audit(tx, "staff.add", "platform_staff", id, { role });
      return { id };
    });
  }

  /** For someone who lost every authenticator. They are signed out everywhere, get an email, and set up a new one when they next sign in. */
  resetSecondFactor(actor: Actor, email: string, reason: string) {
    return this.change(actor, async (tx) => {
      const { id } = (await tx.query<{ id: string | null }>("SELECT platform_find($1) AS id", [email])).rows[0]!;
      if (!id) throw new Problem(404, "no_account", "Nobody has signed in with this address");
      if (id === actor.userId) throw new Problem(409, "own_factor", "Someone else has to reset your own");
      if (!(await tx.query("SELECT reset_second_factor($1) AS done", [id])).rows[0].done) throw new Problem(409, "no_change", "They have no authenticator to reset");
      await audit(tx, "account.factor_reset", "user", id, { reason });
      return { id };
    });
  }

  /** Nobody ends their own role, so there is always an admin left. It works from the person's next request on. */
  endRole(actor: Actor, userId: string, role: StaffRole) {
    return this.change(actor, async (tx) => {
      if (userId === actor.userId) throw new Problem(409, "own_role", "Someone else has to end your own role");
      const { rowCount } = await tx.query("UPDATE platform_staff SET revoked_at = now() WHERE user_id = $1 AND role = $2 AND revoked_at IS NULL", [userId, role]);
      if (!rowCount) throw NOT_FOUND;
      await audit(tx, "staff.end", "platform_staff", userId, { role });
      return { id: userId };
    });
  }
}
