import { Body, Controller, Get, Param, Post, Put, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { int, oneOf, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { parseCopy } from "../sales/availability.js";
import { EditionsService } from "./editions.service.js";

type Body = Record<string, unknown> | undefined;

/** S-INV-05 (bible: /v1/artworks/{id}/editions). A copy is named "3", "ap-1" or "hc-1". */
@Controller("v1/artworks/:id/editions")
@UseGuards(AuthGuard)
export class EditionsController {
  constructor(private readonly editions: EditionsService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.editions.list(actor, uuid("id", id));
  }

  @Post()
  add(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.editions.addProofs(actor, uuid("id", id), oneOf("kind", body?.kind, ["ap", "hc"] as const), int("count", body?.count, 1, 50, true)!);
  }

  @Put(":copy/price")
  price(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("copy") copy: string, @Body() body: Body) {
    return this.editions.setPrice(actor, uuid("id", id), parseCopy("copy", copy), int("price_minor", body?.price_minor, 0, 1e12));
  }

  @Put(":copy/retired")
  retire(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("copy") copy: string, @Body() body: Body) {
    return this.editions.retire(actor, uuid("id", id), parseCopy("copy", copy), text("reason", body?.reason, 300));
  }
}
