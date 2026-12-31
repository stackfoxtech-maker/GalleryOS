import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { open, seal } from "../common/secret-box.js";
import { config } from "../config.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { ProviderError, razorpay, type Keys } from "./razorpay.js";

export interface Connection extends Keys {
  id: string;
  tenantId: string;
}

const STATE = `CASE WHEN i.key_refused THEN 'expired' WHEN i.last_error IS NOT NULL THEN 'degraded' ELSE 'healthy' END`;

/**
 * S-SET-04: a gallery's own payment account, the health of the connection and its log. Secrets are sealed and never
 * leave the API again; the webhook secret shows once, when it is made.
 */
@Injectable()
export class ConnectionsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.integration.manage");
      const razorpay = (
        await tx.query(
          `SELECT i.id, i.key_id, i.key_id LIKE 'rzp_test%' AS test, ${STATE} AS state, i.connected_at, u.display_name AS connected_by, i.last_ok_at, i.last_error, i.last_error_at,
                  i.webhook_secret_enc IS NOT NULL AS has_webhook, i.last_event_at, i.bad_signature_at, i.reconciled_to::text AS reconciled_to
             FROM integrations i JOIN users u ON u.id = i.connected_by WHERE i.disconnected_at IS NULL`,
        )
      ).rows[0] ?? null;
      const log = razorpay ? (await tx.query("SELECT id, ok, what, at FROM integration_log WHERE integration_id = $1 ORDER BY at DESC, id DESC LIMIT 50", [razorpay.id])).rows : [];
      // shortcut: the newest 1,000 events tell how email is doing.
      const mail = (
        await tx.query(
          `SELECT max(published_at) AS last_sent_at, count(*) FILTER (WHERE published_at IS NULL)::int AS waiting, count(*) FILTER (WHERE published_at IS NULL AND attempts > 1)::int AS failing
             FROM (SELECT published_at, attempts FROM outbox ORDER BY occurred_at DESC LIMIT 1000) x`,
        )
      ).rows[0];
      return { razorpay: razorpay && { ...razorpay, log }, email: { configured: Boolean(config.email), ...mail } };
    });
  }

  /** Tries the keys first, so a typing mistake shows here and not when a buyer wants to pay. */
  async connect(actor: Actor, keys: Keys) {
    requireFresh(actor);
    await this.db.tx(actor, (tx) => requirePermission(tx, "settings.integration.manage"));
    try {
      await razorpay(keys, "GET", "/payments?count=1");
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      throw new Problem(409, "keys_refused", e.status === 401 ? "Razorpay does not accept these keys" : "Razorpay could not be reached", e.status === 401 ? "Copy both again from Account & Settings, API keys" : e.message);
    }
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.integration.manage");
      const id = uuidv7();
      const { rowCount } = await tx.query(
        `INSERT INTO integrations (id, tenant_id, provider, key_id, secret_enc, connected_by, last_ok_at) VALUES ($1, app_tenant(), 'razorpay', $2, $3, app_user(), now())
         ON CONFLICT (tenant_id, provider) WHERE disconnected_at IS NULL DO NOTHING`,
        [id, keys.keyId, seal(config.fieldKey, actor.tenantId!, keys.secret)],
      );
      if (!rowCount) throw new Problem(409, "already_connected", "Razorpay is already connected", "Disconnect it first to use other keys");
      await this.log(tx, id, true, "Connected");
      await audit(tx, "integration.connect", "integration", id, { provider: "razorpay", key_id: keys.keyId });
      return { id };
    });
  }

  /** A new secret for the webhook, shown this once. The old one stops working at once. */
  webhookSecret(actor: Actor) {
    requireFresh(actor);
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.integration.manage");
      const secret = randomBytes(24).toString("base64url");
      const { rows } = await tx.query("UPDATE integrations SET webhook_secret_enc = $1, bad_signature_at = NULL WHERE disconnected_at IS NULL RETURNING id", [seal(config.fieldKey, actor.tenantId!, secret)]);
      if (!rows[0]) throw NOT_CONNECTED;
      await this.log(tx, rows[0].id, true, "New webhook secret made");
      await audit(tx, "integration.webhook_secret", "integration", rows[0].id);
      return { secret };
    });
  }

  // --- for the services that use it --------------------------------------------------------------------------------

  async current(tx: Tx): Promise<Connection | null> {
    const row = (await tx.query<{ id: string; tenant_id: string; key_id: string; secret_enc: Buffer }>("SELECT id, tenant_id, key_id, secret_enc FROM integrations WHERE provider = 'razorpay' AND disconnected_at IS NULL")).rows[0];
    return row ? { id: row.id, tenantId: row.tenant_id, keyId: row.key_id, secret: open(config.fieldKey, row.tenant_id, row.secret_enc) } : null;
  }

  /** Calls Razorpay and notes how it went, in a transaction of its own so a failure is kept too. */
  async call<T>(to: Connection, method: "GET" | "POST", path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    try {
      const answer = await razorpay<T>(to, method, path, body, headers);
      await this.note(to, null);
      return answer;
    } catch (e) {
      // A 4xx other than refused keys is about this request, not about the connection.
      if (e instanceof ProviderError) await this.note(to, e.status === 401 || e.status === 0 || e.status >= 500 ? e : null);
      throw e;
    }
  }

  async log(tx: Tx, integrationId: string, ok: boolean, what: string, eventId: string | null = null): Promise<boolean> {
    const { rowCount } = await tx.query(
      "INSERT INTO integration_log (id, tenant_id, integration_id, event_id, ok, what) VALUES ($1, app_tenant(), $2, $3, $4, $5) ON CONFLICT (integration_id, event_id) DO NOTHING",
      [uuidv7(), integrationId, eventId, ok, what],
    );
    return Boolean(rowCount);
  }

  private note(to: Connection, error: ProviderError | null) {
    return this.db.tx({ tenantId: to.tenantId }, async (tx) => {
      const { rows } = await tx.query<{ last_error: string | null }>("SELECT last_error FROM integrations WHERE id = $1", [to.id]);
      if (error) {
        await tx.query("UPDATE integrations SET last_error = $2, last_error_at = now(), key_refused = $3 WHERE id = $1", [to.id, error.message, error.status === 401]);
        if (rows[0]?.last_error !== error.message) await this.log(tx, to.id, false, error.message); // once, not every minute
      } else {
        await tx.query("UPDATE integrations SET last_ok_at = now(), last_error = NULL, key_refused = false WHERE id = $1", [to.id]);
        if (rows[0]?.last_error) await this.log(tx, to.id, true, "Works again");
      }
    });
  }
}

export const NOT_CONNECTED = new Problem(409, "not_connected", "Razorpay is not connected", "An owner or director can connect it under Integrations");
