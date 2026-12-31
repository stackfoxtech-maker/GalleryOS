import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type StaffRole, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { refuseOwn } from "../platform/platform.service.js";
import type { SupportScope } from "./scopes.js";

const AGENTS: readonly StaffRole[] = ["SUP", "PSA"];
const APPROVER = "settings.access.manage"; // §6.7: the gallery's owner
const NOT_FOUND = new Problem(404, "not_found", "Not found");
const LOG = 500;
const STATE = `CASE WHEN g.starts_at IS NULL AND g.revoked_at IS NOT NULL THEN CASE WHEN EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = g.tenant_id AND m.user_id = g.ended_by) THEN 'declined' ELSE 'withdrawn' END
  WHEN g.starts_at IS NULL AND g.requested_at < now() - interval '7 days' THEN 'lapsed' WHEN g.starts_at IS NULL THEN 'requested'
  WHEN g.revoked_at IS NOT NULL OR g.ends_at <= now() THEN 'ended' WHEN g.opened_at IS NULL THEN 'granted' ELSE 'active' END AS state`;
const FACTS = `g.id, g.scopes, g.minutes, g.ticket, g.reason, g.emergency, g.requested_at, g.starts_at, g.ends_at, g.opened_at, g.revoked_at, ${STATE},
  (SELECT count(*)::int FROM support_requests r WHERE r.grant_id = g.id) AS requests`;

export interface NewGrant {
  tenantId: string;
  scopes: SupportScope[];
  minutes: number;
  ticket: string;
  reason: string;
  emergency: boolean;
}

/**
 * S-ADM-08, §6.9: support asks, the owner lets them in for a time, and either side ends it. Db.begin logs and limits what
 * an agent then does; acting_grants gives them the pages of their scopes.
 * shortcut: support only ever looks. Add a scope that may change things when support has a case that needs it.
 */
@Injectable()
export class SupportService {
  constructor(private readonly db: Db) {}

  // --- The platform's side ------------------------------------------------------------------------------------------

  /** shortcut: the newest 100. */
  all(actor: Actor) {
    return this.db.platform(actor, AGENTS, async (tx) => ({
      grants: (await tx.query(`SELECT ${FACTS}, g.tenant_id, t.name AS gallery, platform_name(g.agent_user_id) AS agent, g.agent_user_id = app_user() AS mine FROM support_grants g JOIN tenants t ON t.id = g.tenant_id ORDER BY g.requested_at DESC LIMIT 100`)).rows,
    }));
  }

  one(actor: Actor, id: string) {
    return this.db.platform(actor, AGENTS, async (tx, roles) => {
      const g = (
        await tx.query(
          `SELECT ${FACTS}, g.tenant_id, t.name AS gallery, platform_name(g.agent_user_id) AS agent, g.agent_user_id = app_user() AS mine,
                  platform_name(coalesce(g.approved_by, g.confirmed_by)) AS authorised_by, platform_name(g.ended_by) AS ended_by
             FROM support_grants g JOIN tenants t ON t.id = g.tenant_id WHERE g.id = $1`,
          [id],
        )
      ).rows[0];
      if (!g) throw NOT_FOUND;
      return { ...g, may_end: g.mine || roles.includes("PSA"), log: await this.requests(tx, id) };
    });
  }

  ask(actor: Actor, n: NewGrant) {
    if (n.emergency) requireFresh(actor);
    return this.db.platform(actor, AGENTS, async (tx) => {
      if (!(await tx.query("SELECT 1 FROM tenants WHERE id = $1 AND status <> 'closed'", [n.tenantId])).rowCount) throw NOT_FOUND;
      await refuseOwn(tx, n.tenantId);
      // One that nobody answered in time makes room for the next.
      await tx.query("UPDATE support_grants SET revoked_at = now(), ended_by = app_user() WHERE tenant_id = $1 AND agent_user_id = app_user() AND starts_at IS NULL AND revoked_at IS NULL AND requested_at < now() - interval '7 days'", [n.tenantId]);
      const id = uuidv7();
      const open = await tx.query("SELECT 1 FROM support_grants WHERE tenant_id = $1 AND agent_user_id = app_user() AND revoked_at IS NULL AND ends_at > now()", [n.tenantId]);
      const { rowCount } = open.rowCount
        ? { rowCount: 0 }
        : await tx.query(
            `INSERT INTO support_grants (id, tenant_id, agent_user_id, scopes, minutes, ticket, reason, emergency) VALUES ($1, $2, app_user(), $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
            [id, n.tenantId, n.scopes, n.minutes, n.ticket, n.reason, n.emergency],
          );
      if (!rowCount) throw new Problem(409, "support_open", "You already have access to this gallery or a request that waits", "End it first");
      await audit(tx, n.emergency ? "support.ask_emergency" : "support.ask", "tenant", n.tenantId, { reason: `${n.ticket}: ${n.reason}`, grant: id, scopes: n.scopes, minutes: n.minutes });
      if (!n.emergency) await emit(tx, "support.requested", id, {}, n.tenantId);
      return { id };
    });
  }

  /** "Emergency access without approval is for security incidents only, needs two platform staff, and is disclosed to the owner." */
  confirm(actor: Actor, id: string) {
    requireFresh(actor);
    return this.db.platform(actor, AGENTS, async (tx) => {
      const g = (await tx.query("SELECT tenant_id, agent_user_id = app_user() AS mine FROM support_grants WHERE id = $1 AND emergency FOR UPDATE", [id])).rows[0];
      if (!g) throw NOT_FOUND;
      if (g.mine) throw new Problem(409, "second_person", "Someone else has to confirm this");
      await refuseOwn(tx, g.tenant_id);
      await this.start(tx, id, "confirmed_by");
      await audit(tx, "support.emergency", "tenant", g.tenant_id, { grant: id });
      await emit(tx, "support.emergency", id, {}, g.tenant_id);
      return { id };
    });
  }

  /** The agent goes in: from now on it is active. */
  open(actor: Actor, id: string) {
    return this.db.platform(actor, AGENTS, async (tx) => {
      const { rows } = await tx.query(
        "UPDATE support_grants SET opened_at = coalesce(opened_at, now()) WHERE id = $1 AND agent_user_id = app_user() AND revoked_at IS NULL AND ends_at > now() RETURNING tenant_id",
        [id],
      );
      if (!rows[0]) throw new Problem(409, "not_granted", "This access is not open");
      return { gallery: rows[0].tenant_id };
    });
  }

  finish(actor: Actor, id: string) {
    return this.db.platform(actor, AGENTS, async (tx, roles) => {
      const { rows } = await tx.query("UPDATE support_grants SET revoked_at = now(), ended_by = app_user() WHERE id = $1 AND (agent_user_id = app_user() OR $2) AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now()) RETURNING tenant_id", [id, roles.includes("PSA")]);
      if (!rows[0]) throw new Problem(409, "not_open", "This access has ended already");
      await audit(tx, "support.end", "tenant", rows[0].tenant_id, { grant: id });
      return { id };
    });
  }

  // --- The gallery's side ---------------------------------------------------------------------------------------------

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, APPROVER);
      return { grants: (await tx.query(`${GALLERY} ORDER BY g.requested_at DESC LIMIT 100`)).rows };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, APPROVER);
      const g = (await tx.query(`${GALLERY} AND g.id = $1`, [id])).rows[0];
      if (!g) throw NOT_FOUND;
      return { ...g, log: await this.requests(tx, id) };
    });
  }

  allow(actor: Actor, id: string) {
    requireFresh(actor); // it opens the gallery's records to someone, like giving a role
    return this.owner(actor, async (tx) => {
      await this.start(tx, id, "approved_by");
      await audit(tx, "support.allow", "support_grant", id);
      await emit(tx, "support.decided", id, {}, actor.tenantId);
      return { id };
    });
  }

  /** Says no to a request, or ends what is open: from the agent's next request on. */
  end(actor: Actor, id: string) {
    return this.owner(actor, async (tx) => {
      const { rows } = await tx.query(
        "UPDATE support_grants SET revoked_at = now(), ended_by = app_user() WHERE id = $1 AND revoked_at IS NULL AND (ends_at > now() OR (ends_at IS NULL AND NOT emergency)) RETURNING starts_at",
        [id],
      );
      if (!rows[0]) throw new Problem(409, "not_open", "This access has ended already");
      await audit(tx, rows[0].starts_at ? "support.end" : "support.decline", "support_grant", id);
      if (!rows[0].starts_at) await emit(tx, "support.decided", id, {}, actor.tenantId);
      return { id };
    });
  }

  /** Works in a suspended gallery too: its records are read only, but who looks at them stays the owner's choice. */
  private owner<T>(actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.tx({ userId: actor.userId, sessionId: actor.sessionId }, async (tx) => {
      await tx.query("SELECT set_config('app.tenant_id', $1, true)", [actor.tenantId]);
      if ((await tx.query("SELECT 1 FROM support_session(app_user(), app_tenant())")).rowCount) throw new Problem(403, "support_read_only", "Support can look but not change anything");
      await requirePermission(tx, APPROVER);
      return fn(tx);
    });
  }

  private async start(tx: Tx, id: string, by: "approved_by" | "confirmed_by") {
    const { rowCount } = await tx.query(
      `UPDATE support_grants SET ${by} = app_user(), starts_at = now(), ends_at = now() + make_interval(mins => minutes)
        WHERE id = $1 AND starts_at IS NULL AND revoked_at IS NULL AND requested_at > now() - interval '7 days' AND emergency = $2`,
      [id, by === "confirmed_by"],
    );
    if (!rowCount) throw new Problem(409, "not_waiting", "This request is not waiting for an answer");
  }

  private async requests(tx: Tx, id: string) {
    return (await tx.query("SELECT at, method, path FROM support_requests WHERE grant_id = $1 ORDER BY at DESC, id LIMIT $2", [id, LOG])).rows;
  }
}

/** An emergency shows once it is confirmed; until then nobody has access. */
const GALLERY = `SELECT ${FACTS}, a.display_name AS agent, CASE WHEN g.emergency THEN NULL ELSE p.display_name END AS allowed_by, e.display_name AS ended_by, g.ended_by = g.agent_user_id AS ended_by_agent
  FROM support_grants g JOIN users a ON a.id = g.agent_user_id LEFT JOIN users p ON p.id = g.approved_by LEFT JOIN users e ON e.id = g.ended_by
 WHERE g.tenant_id = app_tenant() AND (NOT g.emergency OR g.starts_at IS NOT NULL)`;
