import { Body, Controller, Delete, Get, Header, Injectable, Param, Post, UseGuards } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { text, uuid } from "../common/input.js";
import { Problem } from "../common/problem.js";
import { Db, type Actor } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";

const MAX_VIEWS = 20;

/** S-INV-01 saved views: each person's own, in one gallery. */
@Injectable()
export class SavedViewsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => (await tx.query("SELECT id, name, query FROM saved_views ORDER BY lower(name)")).rows);
  }

  /** The same name again replaces the view. */
  save(actor: Actor, name: string, query: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const { n } = (await tx.query("SELECT count(*)::int AS n FROM saved_views WHERE lower(name) <> lower($1)", [name])).rows[0];
      if (n >= MAX_VIEWS) throw new Problem(409, "too_many_views", `You can keep ${MAX_VIEWS} views`, "Remove one first");
      const { rows } = await tx.query(
        `INSERT INTO saved_views (id, tenant_id, user_id, name, query) VALUES ($1, app_tenant(), app_user(), $2, $3)
         ON CONFLICT (tenant_id, user_id, lower(name)) DO UPDATE SET name = EXCLUDED.name, query = EXCLUDED.query RETURNING id`,
        [uuidv7(), name, query],
      );
      return rows[0];
    });
  }

  remove(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      if (!(await tx.query("DELETE FROM saved_views WHERE id = $1", [id])).rowCount) throw new Problem(404, "not_found", "Not found");
      return { id };
    });
  }
}

@Controller("v1/saved-views")
@UseGuards(AuthGuard)
export class SavedViewsController {
  constructor(private readonly views: SavedViewsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor) {
    return this.views.list(actor);
  }

  @Post()
  save(@CurrentActor() actor: Actor, @Body() body: Record<string, unknown> | undefined) {
    // Only what an address can hold; the page itself ignores what it does not know.
    return this.views.save(actor, text("name", body?.name, 40, true)!, new URLSearchParams(text("query", body?.query, 500) ?? "").toString().slice(0, 500));
  }

  @Delete(":id")
  remove(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.views.remove(actor, uuid("id", id));
  }
}
