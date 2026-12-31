import { Controller, Get, Header, Param, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, int, oneOf, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { today } from "../finance/tax.js";
import { REPORTS, ReportsService, type Filter } from "./reports.service.js";

type Q = Record<string, unknown>;

/** Without dates, the financial year so far. */
function filter(q: Q): Filter {
  const now = today();
  const april = `${now.slice(5) < "04-01" ? Number(now.slice(0, 4)) - 1 : now.slice(0, 4)}-04-01`;
  const from = q.from ? calendarDay("from", q.from) : april;
  const to = q.to ? calendarDay("to", q.to) : now;
  if (from > to) invalid("from must not be after to");
  if (Date.parse(to) - Date.parse(from) > 1830 * 864e5) invalid("The period can be up to five years");
  return { from, to, location_id: q.location_id ? uuid("location_id", q.location_id) : null };
}

/** S-RPT-01 (bible: /v1/reports/{key}). */
@Controller("v1/reports")
@UseGuards(AuthGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.reports.list(actor);
  }

  @Get(":key")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("key") key: string, @Query() q: Q) {
    return this.reports.get(actor, oneOf("key", key, REPORTS), filter(q));
  }

  @Get(":key/csv")
  @Header("Cache-Control", "no-store")
  @Header("Content-Type", "text/csv; charset=utf-8")
  csv(@CurrentActor() actor: Actor, @Param("key") key: string, @Query() q: Q) {
    return this.reports.csv(actor, oneOf("key", key, REPORTS), filter(q), int("table", q.table === undefined ? 0 : Number(q.table), 0, 9)!);
  }
}
