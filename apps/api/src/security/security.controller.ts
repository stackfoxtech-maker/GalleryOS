import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, list, oneOf, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { ALERTS, SecurityService, TOPICS, type AuditFilter, type Topic } from "./security.service.js";

type Query = Record<string, unknown>;

const filter = (q: Query): AuditFilter => ({
  topic: q.topic ? oneOf("topic", q.topic, Object.keys(TOPICS) as Topic[]) : null,
  person: q.person ? uuid("person", q.person) : null,
  from: q.from ? calendarDay("from", q.from) : null,
  to: q.to ? calendarDay("to", q.to) : null,
});

/** S-SET-06 (bible: /v1/audit). */
@Controller("v1")
@UseGuards(AuthGuard)
export class SecurityController {
  constructor(private readonly security: SecurityService) {}

  @Get("sessions")
  @Header("Cache-Control", "no-store")
  sessions(@CurrentActor() actor: Actor) {
    return this.security.sessions(actor);
  }

  @Post("sessions/:id/end")
  @HttpCode(200)
  end(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.security.end(actor, uuid("id", id));
  }

  @Get("audit")
  @Header("Cache-Control", "no-store")
  log(@CurrentActor() actor: Actor, @Query() q: Query) {
    return this.security.log(actor, filter(q), q.before ? uuid("before", q.before) : null);
  }

  @Put("audit/alerts")
  alerts(@CurrentActor() actor: Actor, @Body() body: { kinds?: unknown }) {
    return this.security.setAlerts(actor, list("kinds", body?.kinds).map((k) => oneOf("kinds", k, ALERTS)));
  }

  @Get("audit.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Cache-Control", "no-store")
  csv(@CurrentActor() actor: Actor, @Query() q: Query) {
    return this.security.csv(actor, filter(q));
  }
}
