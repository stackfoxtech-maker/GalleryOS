import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { oneOf, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { ModerationService, QUEUES } from "./moderation.service.js";
import { ReportsDeskService } from "./reports.service.js";
import { LABELS, OUTCOMES, REASON_CODES, TARGETS } from "./rules.js";

type Json = Record<string, unknown> | undefined;

/** S-ADM-04 (bible: /v1/admin/moderation). */
@Controller("v1/admin/moderation")
@UseGuards(UserGuard)
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("queue") queue: unknown) {
    return this.moderation.list(actor, oneOf("queue", queue, QUEUES, "open"));
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.moderation.get(actor, uuid("id", id));
  }

  @Post(":id/decision")
  @HttpCode(200)
  decide(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.moderation.decide(actor, uuid("id", id), {
      outcome: oneOf("outcome", body?.outcome, OUTCOMES),
      label: body?.label ? oneOf("label", body.label, LABELS) : null,
      note: text("note", body?.note, 2000),
      notify: body?.notify !== false,
    });
  }

  @Post(":id/review")
  @HttpCode(200)
  review(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.moderation.review(actor, uuid("id", id), oneOf("outcome", body?.outcome, ["upheld", "restored"] as const), text("note", body?.note, 2000, true)!);
  }
}

/** Reports by anyone signed in (bible: POST /v1/reports), and the owner's side of a decision. */
@Controller("v1")
export class ReportsDeskController {
  constructor(private readonly desk: ReportsDeskService) {}

  @Post("reports")
  @UseGuards(UserGuard)
  report(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.desk.report(actor, {
      type: oneOf("type", body?.type, TARGETS),
      target: text("target", body?.target, 200, true)!,
      reason: oneOf("reason", body?.reason, REASON_CODES),
      note: text("note", body?.note, 2000),
    });
  }

  @Get("decisions")
  @UseGuards(AuthGuard)
  @Header("Cache-Control", "no-store")
  limits(@CurrentActor() actor: Actor) {
    return this.desk.limits(actor);
  }

  @Get("decisions/:id")
  @UseGuards(UserGuard)
  @Header("Cache-Control", "no-store")
  decision(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.desk.decision(actor, uuid("id", id));
  }

  @Post("decisions/:id/appeal")
  @UseGuards(UserGuard)
  @HttpCode(200)
  appeal(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.desk.appeal(actor, uuid("id", id), text("statement", body?.statement, 3000, true)!, body?.declared === true);
  }
}
