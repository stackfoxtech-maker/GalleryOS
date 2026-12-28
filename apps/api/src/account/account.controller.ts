import { Body, Controller, Get, Header, Post, UseGuards } from "@nestjs/common";
import { CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { Problem } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { AccountService } from "./account.service.js";

@Controller("v1/me")
@UseGuards(UserGuard)
export class MeController {
  constructor(private readonly account: AccountService) {}

  @Get("context")
  @Header("Cache-Control", "no-store")
  context(@CurrentActor() actor: Actor) {
    return this.account.context(actor);
  }
}

@Controller("v1/galleries")
@UseGuards(UserGuard)
export class GalleriesController {
  constructor(private readonly account: AccountService) {}

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Record<string, unknown> | undefined) {
    const name = typeof body?.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (name.length < 2 || name.length > 100) {
      throw new Problem(400, "invalid_request", "The request is not valid", "name must be 2 to 100 characters");
    }
    return this.account.createGallery(actor.userId!, name);
  }
}
