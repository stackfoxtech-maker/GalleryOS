import type { Tx } from "./db.service.js";
import { uuidv7 } from "./uuid.js";

/** Appends to the audit log in the current gallery, as the acting user, inside the transaction that made the change. */
export async function audit(tx: Tx, action: string, entity: string, entityId: string, diff?: unknown): Promise<void> {
  await tx.query(
    `INSERT INTO audit_log (id, tenant_id, actor_id, action, entity, entity_id, diff)
     VALUES ($1, app_tenant(), app_user(), $2, $3, $4, $5)`,
    [uuidv7(), action, entity, entityId, diff === undefined ? null : JSON.stringify(diff)],
  );
}
