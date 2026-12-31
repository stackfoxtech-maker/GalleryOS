import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentActor, UserGuard, VisitorGuard } from "../auth/auth.guard.js";
import { email, oneOf, phone, text, uuid } from "../common/input.js";
import { invalid, Problem } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { GrievancesService, OUTCOMES, type NewGrievance } from "./grievances.service.js";
import { GRIEVANCE_KINDS } from "./rules.js";

type Json = Record<string, unknown> | undefined;

const grievance = (body: Json, source: NewGrievance["source"]): NewGrievance => ({
  kind: oneOf("kind", body?.kind, GRIEVANCE_KINDS),
  source,
  name: text("name", body?.name, 120, true)!,
  email: email("email", body?.email, source === "web"),
  phone: phone("phone", body?.phone),
  url: text("url", body?.url, 500),
  body: text("body", body?.body, 5000, true)!,
});

/** S-PUB-23 (bible: POST /v1/grievances): no account needed. */
@Controller("v1/grievances")
@UseGuards(VisitorGuard)
export class GrievancesController {
  constructor(private readonly grievances: GrievancesService) {}

  @Post()
  file(@CurrentActor() actor: Actor, @Body() body: Json) {
    const g = grievance(body, "web");
    if (g.kind === "copyright" && body?.declared !== true) throw new Problem(422, "declaration_missing", "Confirm that you own the rights or act for the owner");
    return this.grievances.file(actor, g);
  }

  @Get(":number")
  @Header("Cache-Control", "no-store")
  status(@Param("number") number: string) {
    return this.grievances.status(number.slice(0, 40));
  }

  @Post(":number/appeal")
  @HttpCode(200)
  appeal(@Param("number") number: string, @Body() body: Json) {
    return this.grievances.appeal(number.slice(0, 40), text("text", body?.text, 5000, true)!);
  }
}

/** S-ADM-05 (bible: /v1/admin/grievances). */
@Controller("v1/admin/grievances")
@UseGuards(UserGuard)
export class GrievancesAdminController {
  constructor(private readonly grievances: GrievancesService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("show") show: unknown) {
    return this.grievances.list(actor, oneOf("show", show, ["open", "resolved"] as const, "open") === "open");
  }

  @Get("register")
  @Header("Cache-Control", "no-store")
  @Header("Content-Type", "text/csv; charset=utf-8")
  register(@CurrentActor() actor: Actor, @Query("month") month: unknown) {
    if (typeof month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) invalid("month must look like 2027-01");
    return this.grievances.register(actor, month);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.grievances.get(actor, uuid("id", id));
  }

  @Post()
  enter(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.grievances.enter(actor, grievance(body, oneOf("source", body?.source, ["email", "letter", "authority"] as const)));
  }

  @Post(":id/acknowledge")
  @HttpCode(200)
  acknowledge(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.grievances.acknowledge(actor, uuid("id", id));
  }

  @Post(":id/resolve")
  @HttpCode(200)
  resolve(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.grievances.resolve(actor, uuid("id", id), oneOf("outcome", body?.outcome, OUTCOMES), text("answer", body?.answer, 5000, true)!);
  }

  @Post(":id/review")
  @HttpCode(200)
  review(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.grievances.review(actor, uuid("id", id), oneOf("review", body?.review, ["upheld", "changed"] as const), text("note", body?.note, 5000, true)!);
  }

  @Post(":id/hold")
  @HttpCode(200)
  hold(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.grievances.hold(actor, uuid("id", id), text("reason", body?.reason, 500));
  }
}
