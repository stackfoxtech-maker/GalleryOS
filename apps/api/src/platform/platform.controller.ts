import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { int, list, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { pageNumber } from "../presence/presence.controller.js";
import { PlatformService, type Decision } from "./platform.service.js";

type Json = Record<string, unknown> | undefined;

const decision = (body: Json): Decision => ({
  outcome: oneOf("outcome", body?.outcome, ["approved", "more_info", "rejected"] as const),
  checks: list("checks", body?.checks),
  note: text("note", body?.note, 2000),
});

/** The platform's own staff (bible: /v1/admin/*). Who may do what is decided in the service, by staff role. */
@Controller("v1/admin")
@UseGuards(UserGuard)
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get("me")
  me(@CurrentActor() actor: Actor) {
    return this.platform.me(actor);
  }

  @Get("tenants")
  galleries(@CurrentActor() actor: Actor, @Query("q") q: unknown, @Query("status") status: unknown, @Query("page") page: unknown) {
    return this.platform.galleries(actor, { q: text("q", q, 100), status: status ? oneOf("status", status, ["trial", "active", "past_due", "suspended", "closed"] as const) : null, page: pageNumber(page) });
  }

  @Get("tenants/:id")
  gallery(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.platform.gallery(actor, uuid("id", id));
  }

  @Post("tenants/:id/:action")
  @HttpCode(200)
  suspend(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("action") action: string, @Body() body: Json) {
    return this.platform.setSuspended(actor, uuid("id", id), oneOf("action", action, ["suspend", "restore"] as const) === "suspend", text("reason", body?.reason, 1000, true)!);
  }

  @Get("verification")
  queue(@CurrentActor() actor: Actor) {
    return this.platform.queue(actor);
  }

  @Get("listings/:id")
  listing(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.platform.listing(actor, uuid("id", id));
  }

  @Post("listings/:id/decision")
  @HttpCode(200)
  decideListing(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    const d = decision(body);
    if (d.outcome === "more_info") invalid("outcome must be approved or rejected");
    return this.platform.decideListing(actor, uuid("id", id), int("version", body?.version, 1, 2 ** 31 - 1, true)!, d);
  }

  @Get("verification/:id")
  request(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.platform.request(actor, uuid("id", id));
  }

  @Post("verification/:id/take")
  @HttpCode(200)
  take(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.platform.take(actor, uuid("id", id));
  }

  @Post("verification/:id/decision")
  @HttpCode(200)
  decideRequest(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.platform.decideRequest(actor, uuid("id", id), decision(body));
  }

  @Get("documents/:id")
  @Header("Cache-Control", "no-store")
  async document(@CurrentActor() actor: Actor, @Param("id") id: string, @Res() res: Response) {
    const { mime, data } = await this.platform.document(actor, uuid("id", id));
    res.type(mime).send(data);
  }
}
