import type { Tx } from "../db/db.service.js";
import { Problem } from "../common/problem.js";

/**
 * Refuses unless the acting user has an active, unexpired membership in the current gallery with a role that
 * allows `key` (bible §6.1). Run it inside the same transaction as the work it guards.
 * shortcut: grant scopes, draft and approval modes and plan limits are not applied yet, so only plain
 * "allow" grants pass; add them with the first module whose records carry a location or an owner.
 */
export async function requirePermission(tx: Tx, key: string): Promise<void> {
  if (!(await hasPermission(tx, key))) throw new Problem(403, "forbidden", "You do not have access to this", `Needs ${key}`);
}

/** As requirePermission, for deciding what to show, e.g. prices only to people who may see them. */
export async function hasPermission(tx: Tx, key: string): Promise<boolean> {
  const { rowCount } = await tx.query(
    `SELECT 1 FROM memberships m
       JOIN member_roles mr ON mr.membership_id = m.id
       JOIN role_permissions rp ON rp.role_id = mr.role_id
      WHERE m.user_id = app_user() AND m.tenant_id = app_tenant() AND m.status = 'active'
        AND (m.expires_at IS NULL OR m.expires_at > now())
        AND rp.permission_key = $1 AND rp.mode = 'allow'
      LIMIT 1`,
    [key],
  );
  return Boolean(rowCount);
}
