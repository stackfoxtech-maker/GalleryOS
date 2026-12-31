import { Injectable, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import pg from "pg";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";

export type Tx = pg.PoolClient;

// bigint columns (money in minor units) as numbers. The API caps them at 1e15, inside Number's exact range.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`bigint ${value} is too large for a number`);
  return n;
});

/** Who is acting. Visitors on public pages have neither. */
export interface Actor {
  userId?: string;
  tenantId?: string;
  /** The session the request came with, and when its person last typed a one-time code (Unix seconds). */
  sessionId?: string;
  signedInAt?: number;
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
      const { rows } = await client.query<{ live: boolean }>(
        "SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true), $3::uuid IS NULL OR session_live($3) AS live",
        [actor.tenantId ?? "", actor.userId ?? "", actor.sessionId ?? null],
      );
      if (!rows[0]!.live) throw new Problem(401, "unauthorized", "Sign in again");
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
