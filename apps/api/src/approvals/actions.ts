import { hasPermission, ownOnly, unlimited } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import type { Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";

interface ActionRule {
  entity: string;
  needs: string;
  /** A manager's grant, limited to their location, is not enough: "MGR within own limit". */
  all?: boolean;
  by?: (tx: Tx) => Promise<boolean>;
  /** Approving takes a fresh sign-in (§6.8). */
  fresh?: boolean;
}

/** Not only for the person's own records. */
const wide = async (tx: Tx, key: string) => !(await ownOnly(tx, key));
/** Asked for by the screen that prepares it (openRequest), not by itself. */
const nobody = async () => false;

/**
 * §6.7: what can be asked for, and the permission that approving it takes. `by` lets people ask who hold another
 * permission; otherwise asking takes an "approval" grant (A in the §6.5 matrix) of the same permission.
 */
export const ACTIONS = {
  credit_note: { entity: "invoice", needs: "sales.creditnote.issue" },
  refund: { entity: "payment", needs: "finance.refund.approve", by: (tx: Tx) => wide(tx, "finance.payment.record") },
  discount: { entity: "invoice", needs: "sales.discount.approve", all: true, by: (tx: Tx) => hasPermission(tx, "sales.invoice.draft") },
  price: { entity: "artwork", needs: "inventory.price.write" },
  publish: { entity: "artwork", needs: "inventory.work.publish" },
  archive: { entity: "artwork", needs: "inventory.work.archive" },
  payout: { entity: "payout", needs: "finance.payout.release", by: nobody, fresh: true },
  bank_details: { entity: "payee", needs: "finance.bank.approve", by: nobody, fresh: true },
  // About the person who asks: they get the file.
  inventory_export: { entity: "user", needs: "inventory.export.run" },
  contact_export: { entity: "user", needs: "crm.contact.export" },
} as const satisfies Record<string, ActionRule>;

export type Action = keyof typeof ACTIONS;
export const ACTION_NAMES = Object.keys(ACTIONS) as Action[];

/** What the acting user has to ask for, because they may not do it themselves. */
export async function mayRequest(tx: Tx): Promise<Action[]> {
  const { rows } = await tx.query<{ key: string }>(
    `SELECT DISTINCT rp.permission_key AS key FROM memberships m JOIN member_roles mr ON mr.membership_id = m.id JOIN role_permissions rp ON rp.role_id = mr.role_id
      WHERE m.user_id = app_user() AND m.tenant_id = app_tenant() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now()) AND rp.mode = 'approval'`,
  );
  const found: Action[] = [];
  for (const name of ACTION_NAMES) {
    const action: ActionRule = ACTIONS[name];
    const asks = action.by ? await action.by(tx) : rows.some((r) => r.key === action.needs);
    if (asks && !(await (action.all ? unlimited : wide)(tx, action.needs))) found.push(name);
  }
  return found;
}

/** Puts a question in the inbox. The caller has checked that the person may ask it. */
export async function openRequest(tx: Tx, r: { action: Action; entityId: string; payload: Record<string, unknown>; summary: string; reason: string }): Promise<string> {
  await expireRequests(tx);
  const id = uuidv7();
  const { rowCount } = await tx.query(
    `INSERT INTO approvals (id, tenant_id, action, entity, entity_id, payload, summary, reason, requested_by)
     VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, app_user()) ON CONFLICT DO NOTHING`,
    [id, r.action, ACTIONS[r.action].entity, r.entityId, JSON.stringify(r.payload), r.summary, r.reason],
  );
  if (!rowCount) throw new Problem(409, "already_requested", "This is already waiting for approval");
  await emit(tx, "approval.requested", id, {});
  await audit(tx, "approval.request", "approval", id, { action: r.action, entity_id: r.entityId, ...r.payload });
  return id;
}

export async function expireRequests(tx: Tx): Promise<void> {
  const { rows } = await tx.query("SELECT current_setting('transaction_read_only') = 'on' AS suspended"); // it may still look at the list
  if (!rows[0].suspended) await tx.query("UPDATE approvals SET status = 'expired' WHERE status = 'pending' AND expires_at <= now()");
}

/** The people who can approve `action`. */
export async function approvers(tx: Tx, action: Action): Promise<{ id: string; email: string | null }[]> {
  const rule: ActionRule = ACTIONS[action];
  const holds = (n: number) => `EXISTS (SELECT 1 FROM member_roles mr JOIN role_permissions rp ON rp.role_id = mr.role_id
     WHERE mr.membership_id = m.id AND rp.permission_key = $${n} AND rp.mode = 'allow'`;
  const { rows } = await tx.query<{ id: string; email: string | null }>(
    `SELECT u.id, u.email FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.tenant_id = app_tenant() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now()) AND u.deleted_at IS NULL
        AND ${holds(1)}) AND ${holds(2)} AND rp.scope ${rule.all ? "= 'all'" : "NOT IN ('own','booth','self')"})`,
    ["approvals.decide", rule.needs],
  );
  return rows;
}
