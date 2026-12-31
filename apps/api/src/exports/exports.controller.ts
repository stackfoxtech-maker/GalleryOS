import { Body, Controller, Get, Header, Param, Post, StreamableFile, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { oneOf, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { EXPORT_KINDS, ExportsService } from "./exports.service.js";

/** S-SET-07 (bible: /v1/exports). */
@Controller("v1/exports")
@UseGuards(AuthGuard)
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor) {
    return this.exports.list(actor);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Record<string, unknown> | undefined) {
    return this.exports.create(actor, oneOf("kind", body?.kind, EXPORT_KINDS));
  }

  @Get(":id/file")
  @Header("Cache-Control", "no-store")
  async file(@CurrentActor() actor: Actor, @Param("id") id: string) {
    const { name, type, body } = await this.exports.download(actor, uuid("id", id));
    return new StreamableFile(body, { type, disposition: `attachment; filename="${name}"`, length: body.length });
  }
}
