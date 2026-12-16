import { Injectable, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import pg from "pg";
import { config } from "../config.js";

export type Tx = pg.PoolClient;

/** Who is acting. Visitors on public pages have neither. */
export interface Actor {
  userId?: string;
  tenantId?: string;
}

@Injectable()
export class Db implements OnModuleInit, OnApplicationShutdown {
  private readonly pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

  async onModuleInit() {
    // Row-level security is the tenant wall (bible §25.4), so refuse a role that skips it.
    const { rows } = await this.pool.query<{ safe: boolean }>(
      "SELECT NOT (rolsuper OR rolbypassrls) AS safe FROM pg_roles WHERE rolname = current_user",
    );
    if (!rows[0]?.safe) throw new Error("DATABASE_URL must use a role that cannot bypass row-level security");
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }

  /** Runs fn in one transaction with app.tenant_id and app.user_id set for row-level security. */
  async tx<T>(actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [
        actor.tenantId ?? "",
        actor.userId ?? "",
      ]);
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => (broken = true));
      throw e;
    } finally {
      client.release(broken);
    }
  }
}
