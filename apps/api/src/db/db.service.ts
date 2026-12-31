import { Injectable, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import pg from "pg";
import { SECOND_FACTOR } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";

export type Tx = pg.PoolClient;

// bigint columns (money in minor units) as numbers. The API caps them at 1e15, inside Number's exact range.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`bigint ${value} is too large for a number`);
  return n;
});

/** What platform staff do (bible §6.3). */
export type StaffRole = "PSA" | "VER" | "TNS" | "SUP" | "PCUR" | "PFIN";

/** Who is acting. Visitors on public pages have neither. */
export interface Actor {
  userId?: string;
  tenantId?: string;
  /** The session the request came with, and when its person last typed a one-time code (Unix seconds). */
  sessionId?: string;
  signedInAt?: number;
  /** For the few things open to someone who has not finished signing up (S-PUB-21). */
  unfinished?: true;
  /** What was asked for, so support access can be logged; `noted` once it is. */
  request?: { method: string; path: string; noted?: boolean };
}

/** S-PUB-21: nobody uses an account before saying they are 18; the web app sends them to that page. */
const UNFINISHED = new Problem(403, "sign_up_unfinished", "Finish signing up first");
const UNDER_AGE = new Problem(403, "under_age", "You must be 18 or older to use Gallery OS");
const LOOK_ONLY = new Problem(403, "support_read_only", "Support can look but not change anything");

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
    let support = false;
    try {
      support = await this.begin(client, actor);
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => (broken = true));
      if (support && (e as { code?: string }).code === "25006") throw LOOK_ONLY;
      if ((e as { code?: string }).code === "25006") throw new Problem(403, "suspended", "This gallery is suspended", "You can look at records but not change them");
      throw e;
    } finally {
      client.release(broken);
    }
  }

  /** Opens the transaction for the actor; true when they are in the gallery for support (§6.9): then they only look, and the request is on record before it is answered. */
  private async begin(client: Tx, actor: Actor): Promise<boolean> {
    if (actor.userId && !actor.sessionId) throw new Error("a person acts through their session, which is what gets checked");
    await client.query("BEGIN");
    const { rows } = await client.query<{ live: boolean; adult: boolean | null; locked: boolean; support: string | null }>(
      `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true), $3::uuid IS NULL OR session_live($3) AS live, $3 IS NULL OR is_adult(nullif($2, '')::uuid) AS adult, $3 IS NOT NULL AND tenant_locked(nullif($1, '')::uuid) AS locked,
              (SELECT id FROM support_session(nullif($2, '')::uuid, nullif($1, '')::uuid)) AS support`,
      [actor.tenantId ?? "", actor.userId ?? "", actor.sessionId ?? null],
    );
    const { live, adult, locked, support } = rows[0]!;
    if (!live) throw new Problem(401, "unauthorized", "Sign in again");
    if (!adult && !actor.unfinished) throw adult === null ? UNFINISHED : UNDER_AGE;
    if (support && !actor.request?.noted) {
      if (actor.request?.method !== "GET") throw LOOK_ONLY;
      await client.query(
        "INSERT INTO support_requests (tenant_id, grant_id, agent_user_id, authorised_by, method, path) SELECT app_tenant(), id, app_user(), authorised_by, $1, $2 FROM support_session(app_user(), app_tenant())",
        [actor.request.method, actor.request.path],
      );
      await client.query("COMMIT");
      actor.request.noted = true;
      return this.begin(client, actor);
    }
    if (locked || support) await client.query("SET TRANSACTION READ ONLY"); // a suspended gallery looks but does not change
    return support !== null;
  }

  /**
   * One transaction for a member of the platform's own staff, in the database role app_platform and in no gallery: the
   * tenant walls hide every business record from it. Anyone else is told the page does not exist.
   */
  platform<T>(actor: Actor, allowed: readonly StaffRole[], fn: (tx: Tx, roles: StaffRole[]) => Promise<T>): Promise<T> {
    return this.tx({ userId: actor.userId, sessionId: actor.sessionId }, async (tx) => {
      await tx.query("SET LOCAL ROLE app_platform");
      const { rows } = await tx.query<{ role: StaffRole }>("SELECT role FROM platform_staff WHERE user_id = app_user() AND revoked_at IS NULL");
      const roles = rows.map((r) => r.role);
      if (!roles.some((r) => allowed.includes(r))) throw new Problem(404, "not_found", "Not found");
      if (!(await tx.query("SELECT has_second_factor(app_user()) AS on")).rows[0].on) throw SECOND_FACTOR;
      return fn(tx, roles);
    });
  }
}
