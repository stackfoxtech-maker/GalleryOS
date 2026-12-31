import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";

export interface NewInvitation {
  email: string;
  role: string;
  locationId: string | null;
  accessUntil: string | null; // YYYY-MM-DD, the last day of access
}

export interface MemberChange {
  role?: string;
  status?: "active" | "suspended" | "ended";
}

const INVITE_DAYS = 7;
const DAILY_INVITES = 50;
const DAILY_INVITES_PER_PERSON = 5;
const NOT_FOUND = new Problem(404, "not_found", "Not found");
const LIVE = "m.status IN ('active','suspended') AND (m.expires_at IS NULL OR m.expires_at > now())";

async function roleId(tx: Tx, code: string): Promise<string> {
  const { rows } = await tx.query<{ id: string }>("SELECT id FROM roles WHERE code = $1 AND tenant_id IS NULL", [code]);
  if (!rows[0]) throw new Problem(400, "invalid_request", "The request is not valid", "role is not a known role");
  return rows[0].id;
}

/**
 * Emails the invitation, within a daily limit: anyone can open a gallery, name it anything and type any
 * address, so without one this would send strangers' text to strangers. Run it after the invitation is saved.
 */
async function sendInvitation(tx: Tx, id: string): Promise<void> {
  const { rows } = await tx.query<{ gallery: number; person: number }>(
    `SELECT count(*) AS gallery, count(*) FILTER (WHERE i.email = (SELECT email FROM invitations WHERE id = $1)) AS person
       FROM outbox o JOIN invitations i ON i.id = o.aggregate_id
      WHERE o.type = 'invitation.sent' AND o.occurred_at > now() - interval '1 day'`,
    [id],
  );
  if (rows[0]!.gallery >= DAILY_INVITES || rows[0]!.person >= DAILY_INVITES_PER_PERSON) {
    throw new Problem(429, "too_many_invitations", "Too many invitations sent today", "Try again tomorrow");
  }
  await emit(tx, "invitation.sent", id);
}

/** S-SET-02: "the last owner cannot be removed". Run after the change, in its transaction. */
async function assertOwnerRemains(tx: Tx): Promise<void> {
  const { rowCount } = await tx.query(
    `SELECT 1 FROM memberships m JOIN member_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id
      WHERE r.code = 'OWN' AND r.tenant_id IS NULL AND m.status = 'active'
        AND (m.expires_at IS NULL OR m.expires_at > now()) LIMIT 1`,
  );
  if (!rowCount) throw new Problem(409, "last_owner", "A gallery needs at least one owner", "Make someone else an owner first");
}

/**
 * S-SET-02 users, roles and access. A role change applies on the next request: every request reads
 * permissions from the database.
 * shortcut: one built-in role per person, no custom roles (R2).
 */
@Injectable()
export class MembersService {
  constructor(private readonly db: Db) {}

  roles(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.access.manage");
      return (await tx.query("SELECT code, name FROM roles WHERE tenant_id IS NULL ORDER BY name")).rows;
    });
  }

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.access.manage");
      const members = await tx.query(
        `SELECT m.id, u.display_name, u.email, u.phone, m.location_id, l.name AS location, m.expires_at,
                CASE WHEN m.expires_at <= now() THEN 'expired' ELSE m.status END AS status,
                coalesce(array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles,
                has_second_factor(u.id) AS second_factor, coalesce(bool_or(r.second_factor), false) AS second_factor_required
           FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN locations l ON l.id = m.location_id
           LEFT JOIN member_roles mr ON mr.membership_id = m.id LEFT JOIN roles r ON r.id = mr.role_id
          WHERE m.status <> 'ended'
          GROUP BY m.id, u.id, l.name ORDER BY u.display_name, m.id`,
      );
      const invitations = await tx.query(
        `SELECT i.id, i.email, r.code AS role, i.location_id, l.name AS location, i.access_until, i.expires_at,
                CASE WHEN i.expires_at <= now() THEN 'expired' ELSE 'invited' END AS status
           FROM invitations i JOIN roles r ON r.id = i.role_id LEFT JOIN locations l ON l.id = i.location_id
          WHERE i.status = 'pending' ORDER BY i.created_at DESC`,
      );
      return { members: members.rows, invitations: invitations.rows };
    });
  }

  invite(actor: Actor, input: NewInvitation) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.access.manage");
      requireFresh(actor);
      const role = await roleId(tx, input.role);
      const member = await tx.query(
        `SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE lower(u.email) = $1 AND ${LIVE}`,
        [input.email],
      );
      if (member.rowCount) throw new Problem(409, "already_member", "This person is already a member", "Change their role instead");
      const id = uuidv7();
      try {
        await tx.query("SAVEPOINT invite");
        // Access runs to the end of the chosen day in India. shortcut: galleries have no time zone yet.
        await tx.query(
          `INSERT INTO invitations (id, tenant_id, email, role_id, location_id, access_until, invited_by, expires_at)
           VALUES ($1, app_tenant(), $2, $3, $4, (($5::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'), app_user(),
                   now() + make_interval(days => $6))`,
          [id, input.email, role, input.locationId, input.accessUntil, INVITE_DAYS],
        );
      } catch (e) {
        await tx.query("ROLLBACK TO SAVEPOINT invite");
        const code = (e as { code?: string }).code;
        if (code === "23505") throw new Problem(409, "already_invited", "This person is already invited", "Resend the invitation instead");
        if (code === "23503") throw new Problem(400, "invalid_request", "The request is not valid", "location_id is not one of this gallery's locations");
        throw e;
      }
      await sendInvitation(tx, id);
      await audit(tx, "invitation.create", "invitation", id, input);
      return { id, email: input.email, role: input.role, status: "invited" };
    });
  }

  resend(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.access.manage");
      const { rows } = await tx.query(
        `UPDATE invitations SET expires_at = now() + make_interval(days => $2)
          WHERE id = $1 AND status = 'pending' RETURNING id, expires_at`,
        [id, INVITE_DAYS],
      );
      if (!rows[0]) throw NOT_FOUND;
      await sendInvitation(tx, id);
      await audit(tx, "invitation.resend", "invitation", id);
      return rows[0];
    });
  }

  revoke(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.access.manage");
      const { rowCount } = await tx.query("UPDATE invitations SET status = 'revoked' WHERE id = $1 AND status = 'pending'", [id]);
      if (!rowCount) throw NOT_FOUND;
      await audit(tx, "invitation.revoke", "invitation", id);
      return { id, status: "revoked" };
    });
  }

  update(actor: Actor, id: string, change: MemberChange) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.access.manage");
      // One access change at a time per gallery, so two owners cannot demote each other at once.
      await tx.query("SELECT 1 FROM tenants WHERE id = app_tenant() FOR UPDATE");
      const { rowCount } = await tx.query("SELECT 1 FROM memberships WHERE id = $1 AND status <> 'ended'", [id]);
      if (!rowCount) throw NOT_FOUND;
      if (change.role) {
        requireFresh(actor);
        const role = await roleId(tx, change.role);
        await tx.query("DELETE FROM member_roles WHERE membership_id = $1", [id]);
        await tx.query("INSERT INTO member_roles (tenant_id, membership_id, role_id) VALUES (app_tenant(), $1, $2)", [id, role]);
      }
      if (change.status) await tx.query("UPDATE memberships SET status = $2 WHERE id = $1", [id, change.status]);
      await assertOwnerRemains(tx);
      await audit(tx, "member.update", "membership", id, change);
      return { id, ...change };
    });
  }

  /** The invitee accepts: they join the gallery with the invited role, location and end date. */
  accept(actor: Actor, id: string) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      // No gallery is set yet, so only the invitee's own open invitations are visible (invitee_read).
      const found = await tx.query<{ tenant_id: string }>("SELECT tenant_id FROM invitations WHERE id = $1", [id]);
      const tenantId = found.rows[0]?.tenant_id;
      if (!tenantId) throw NOT_FOUND;
      await tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      await tx.query("SELECT 1 FROM tenants WHERE id = app_tenant() FOR UPDATE");
      const { rows } = await tx.query<{ role_id: string; location_id: string | null; access_until: Date | null }>(
        `UPDATE invitations SET status = 'accepted', accepted_at = now()
          WHERE id = $1 AND status = 'pending' AND expires_at > now() AND email = app_user_email()
          RETURNING role_id, location_id, access_until`,
        [id],
      );
      const invitation = rows[0];
      if (!invitation) throw new Problem(410, "invitation_expired", "This invitation has expired", "Ask the gallery to resend it");
      // Someone who left or whose access ran out comes back through the same membership row.
      const membership = await tx.query<{ id: string }>(
        `INSERT INTO memberships (id, tenant_id, user_id, location_id, status, expires_at)
         VALUES ($1, app_tenant(), app_user(), $2, 'active', $3)
         ON CONFLICT (tenant_id, user_id) DO UPDATE
            SET location_id = EXCLUDED.location_id, status = 'active', expires_at = EXCLUDED.expires_at
         RETURNING id`,
        [uuidv7(), invitation.location_id, invitation.access_until],
      );
      const membershipId = membership.rows[0]!.id;
      await tx.query("DELETE FROM member_roles WHERE membership_id = $1", [membershipId]);
      await tx.query("INSERT INTO member_roles (tenant_id, membership_id, role_id) VALUES (app_tenant(), $1, $2)", [
        membershipId,
        invitation.role_id,
      ]);
      await assertOwnerRemains(tx);
      await audit(tx, "invitation.accept", "invitation", id);
      return { gallery_id: tenantId };
    });
  }
}
