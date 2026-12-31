import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { list, oneOf, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { website } from "../presence/presence.controller.js";
import { ClaimsAdminService, type Facts } from "./claims.service.js";

type Json = Record<string, unknown> | undefined;

const facts = (body: Json): Facts => ({
  name: text("name", body?.name, 100, true)!,
  city: text("city", body?.city, 80, true)!,
  address: text("address", body?.address, 300),
  website: website(body?.website),
});

/** S-ADM-03 (bible: /v1/admin/claims). */
@Controller("v1/admin/claims")
@UseGuards(UserGuard)
export class ClaimsAdminController {
  constructor(private readonly claims: ClaimsAdminService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.claims.list(actor);
  }

  /** A new unclaimed listing. */
  @Post("listings")
  create(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.claims.create(actor, facts(body));
  }

  @Get("listings/:id")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.claims.get(actor, uuid("id", id));
  }

  @Post("listings/:id/notes")
  note(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.claims.note(actor, uuid("id", id), text("body", body?.body, 2000, true)!);
  }

  @Post("listings/:id/remove")
  @HttpCode(200)
  remove(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.claims.remove(actor, uuid("id", id), text("reason", body?.reason, 1000, true)!);
  }

  @Post(":id/decision")
  @HttpCode(200)
  decide(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    const outcome = oneOf("outcome", body?.outcome, ["approved", "more_info", "rejected", "split"] as const);
    return this.claims.decide(actor, uuid("id", id), { outcome, checks: list("checks", body?.checks), note: text("note", body?.note, 2000) }, outcome === "split" ? facts(body) : null);
  }

  @Post(":id/reverse")
  @HttpCode(200)
  reverse(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.claims.reverse(actor, uuid("id", id), text("note", body?.note, 2000, true)!);
  }
}
