import type { Tx } from "./db.service.js";
import { uuidv7 } from "./uuid.js";

/** Adds a domain event in the current gallery, inside the transaction that made the change (bible §25.5). */
export async function emit(tx: Tx, type: string, aggregateId: string, data: Record<string, unknown> = {}): Promise<void> {
  await tx.query("INSERT INTO outbox (event_id, tenant_id, type, aggregate_id, data) VALUES ($1, app_tenant(), $2, $3, $4)", [
    uuidv7(),
    type,
    aggregateId,
    JSON.stringify(data),
  ]);
}
