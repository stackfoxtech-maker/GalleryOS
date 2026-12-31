import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import type { Mapping } from "./fields.js";
import { ImportsService } from "./imports.service.js";

type Body = Record<string, unknown> | undefined;

function mapping(value: unknown): Mapping {
  if (typeof value !== "object" || !value || Array.isArray(value)) invalid("mapping must be an object of field: column number");
  return Object.fromEntries(Object.entries(value).map(([field, at]) => [field, int(`mapping.${field}`, at, 0, 1000, true)!]));
}

/** S-INV-06 (bible: /v1/artworks/import jobs); contacts use the same steps. */
@Controller("v1/imports")
@UseGuards(AuthGuard)
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.imports.list(actor);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    if (typeof body?.csv !== "string") invalid("csv must be text");
    return this.imports.create(actor, oneOf("kind", body?.kind, ["works", "contacts"] as const), text("file_name", body?.file_name, 200, true)!, body!.csv as string);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.imports.get(actor, uuid("id", id));
  }

  @Put(":id/mapping")
  map(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.imports.map(actor, uuid("id", id), mapping(body?.mapping), {
      unit: oneOf("unit", body?.unit, ["cm", "mm", "in"] as const, "cm"),
      status: oneOf("status", body?.status, ["available", "draft"] as const, "available"),
    });
  }

  @Post(":id/run")
  @HttpCode(200)
  run(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.imports.run(actor, uuid("id", id), int("rows", body?.rows, 1, 100_000, true)!);
  }

  @Post(":id/undo")
  @HttpCode(200)
  undo(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.imports.undo(actor, uuid("id", id));
  }

  @Get(":id/failed.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Cache-Control", "no-store")
  failed(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.imports.failed(actor, uuid("id", id));
  }
}
