import { hasPermission, ownOnly, unlimited } from "../access/access.js";
import type { Tx } from "../db/db.service.js";

interface ActionRule {
  entity: string;
  needs: string;
  /** A manager's grant, limited to their location, is not enough: "MGR within own limit". */
  all?: boolean;
  by?: (tx: Tx) => Promise<boolean>;
}

/** Not only for the person's own records. */
const wide = async (tx: Tx, key: string) => !(await ownOnly(tx, key));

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
