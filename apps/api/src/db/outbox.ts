import type { Tx } from "./db.service.js";
import { uuidv7 } from "./uuid.js";

/** Adds a domain event in the current gallery (or `tenantId`, when platform staff act), inside the transaction that made the change (bible §25.5). */
export async function emit(tx: Tx, type: string, aggregateId: string, data: Record<string, unknown> = {}, tenantId: string | null = null): Promise<void> {
  await tx.query("INSERT INTO outbox (event_id, tenant_id, type, aggregate_id, data) VALUES ($1, coalesce($5, app_tenant()), $2, $3, $4)", [
    uuidv7(),
    type,
    aggregateId,
    JSON.stringify(data),
    tenantId,
  ]);
}
