import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { int, list, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { MINUTES, SCOPES, type SupportScope } from "./scopes.js";
import { SupportService } from "./support.service.js";

type Json = Record<string, unknown> | undefined;

/** S-ADM-08 (bible: /v1/admin/support-grants). */
@Controller("v1/admin/support-grants")
@UseGuards(UserGuard)
export class SupportAdminController {
  constructor(private readonly support: SupportService) {}

  @Get()
  all(@CurrentActor() actor: Actor) {
    return this.support.all(actor);
  }

  @Post()
  ask(@CurrentActor() actor: Actor, @Body() body: Json) {
    const scopes = list("scopes", body?.scopes).map((s) => oneOf("scopes", s, Object.keys(SCOPES) as SupportScope[]));
    if (!scopes.length) invalid("Choose what you need to see");
    const minutes = int("minutes", body?.minutes, 1, 1440, true)!;
    if (!MINUTES.includes(minutes)) invalid("minutes is not one of the choices");
    return this.support.ask(actor, {
      tenantId: uuid("tenant_id", body?.tenant_id),
      scopes,
      minutes,
      ticket: text("ticket", body?.ticket, 100, true)!,
      reason: text("reason", body?.reason, 1000, true)!,
      emergency: body?.emergency === true,
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  one(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.support.one(actor, uuid("id", id));
  }

  @Post(":id/confirm")
  @HttpCode(200)
  confirm(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.support.confirm(actor, uuid("id", id));
  }

  @Post(":id/open")
  @HttpCode(200)
  open(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.support.open(actor, uuid("id", id));
  }

  @Post(":id/end")
  @HttpCode(200)
  end(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.support.finish(actor, uuid("id", id));
  }
}

/** The gallery's side of it: who asked, who is in, and what they opened. */
@Controller("v1/support-grants")
@UseGuards(AuthGuard)
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.support.list(actor);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.support.get(actor, uuid("id", id));
  }

  @Post(":id/allow")
  @HttpCode(200)
  allow(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.support.allow(actor, uuid("id", id));
  }

  @Post(":id/end")
  @HttpCode(200)
  end(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.support.end(actor, uuid("id", id));
  }
}
