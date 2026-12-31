import { Body, Controller, Get, Header, Param, Post, Put, StreamableFile, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { oneOf, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { EXPORT_KINDS, ExportsService, QUIET_YEARS } from "./exports.service.js";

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

  @Get("rules")
  @Header("Cache-Control", "no-store")
  rules(@CurrentActor() actor: Actor) {
    return this.exports.rules(actor);
  }

  @Put("rules/copies")
  copies(@CurrentActor() actor: Actor, @Body() body: Record<string, unknown> | undefined) {
    return this.exports.setCopies(actor, body?.every === null ? null : oneOf("every", body?.every, ["week", "month"] as const));
  }

  @Put("rules/contacts")
  contacts(@CurrentActor() actor: Actor, @Body() body: Record<string, unknown> | undefined) {
    return this.exports.setContacts(actor, body?.years === null ? null : QUIET_YEARS.find((y) => y === body?.years) ?? invalid(`years must be null or one of ${QUIET_YEARS.join(", ")}`));
  }

  @Get(":id/file")
  @Header("Cache-Control", "no-store")
  async file(@CurrentActor() actor: Actor, @Param("id") id: string) {
    const { name, type, body } = await this.exports.download(actor, uuid("id", id));
    return new StreamableFile(body, { type, disposition: `attachment; filename="${name}"`, length: body.length });
  }
}
