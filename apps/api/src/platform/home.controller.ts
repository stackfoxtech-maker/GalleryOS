import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { MODULES, type ModuleId } from "../discovery/layout.js";
import { CATEGORIES } from "../inventory/artworks.service.js";
import { HomeService, type LayoutInput } from "./home.service.js";

type Json = Record<string, unknown> | undefined;
const MAX_SLIDES = 20;
const MAX_LINKS = 50;

/** "2027-01-05T18:30" by the clock in India, where the editors work; empty is null. */
function moment(field: string, value: unknown): Date | null {
  const typed = text(field, value, 16);
  if (!typed) return null;
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(typed) ? new Date(`${typed}:00+05:30`) : new Date(NaN);
  if (Number.isNaN(at.getTime())) invalid(`${field} must be a day and a time`);
  return at;
}

function array(field: string, value: unknown, max: number): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) invalid(`${field} must be a list of up to ${max}`);
  return value;
}
const links = (field: string, value: unknown) => array(field, value, MAX_LINKS).map((l) => text(field, l, 500, true)!);

function layout(body: Json): LayoutInput {
  const ids = Object.keys(MODULES) as ModuleId[];
  const modules = array("modules", body?.modules, ids.length).map((m) => ({ id: oneOf("module", (m as Json)?.id, ids), hidden: (m as Json)?.hidden === true }));
  if (new Set(modules.map((m) => m.id)).size !== modules.length) invalid("A module is there twice");
  const categories = array("categories", body?.categories, CATEGORIES.length).map((c) => oneOf("category", c, CATEGORIES));
  const hero = array("hero", body?.hero, MAX_SLIDES).map((s, i) => {
    const slide = s as Json;
    const [from, until] = [moment(`Slide ${i + 1}: from`, slide?.from), moment(`Slide ${i + 1}: until`, slide?.until)];
    if (from && until && from >= until) invalid(`Slide ${i + 1} ends before it starts`);
    return {
      link: text(`Slide ${i + 1}: link`, slide?.link, 500, true)!,
      headline: text(`Slide ${i + 1}: headline`, slide?.headline, 120),
      city: text(`Slide ${i + 1}: city`, slide?.city, 80),
      from: from?.toISOString() ?? null,
      until: until?.toISOString() ?? null,
    };
  });
  return { modules, categories: [...new Set(categories)], hero, pins: links("pins", body?.pins), excluded: links("excluded", body?.excluded), note: text("note", body?.note, 500) };
}

/** S-ADM-06 (bible: /v1/admin/home). */
@Controller("v1/admin/home")
@UseGuards(UserGuard)
export class HomeAdminController {
  constructor(private readonly home: HomeService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.home.list(actor);
  }

  @Post("draft")
  draft(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.home.draft(actor, body?.from ? uuid("from", body.from) : null);
  }

  @Get(":id")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.home.get(actor, uuid("id", id));
  }

  @Get(":id/preview")
  preview(@CurrentActor() actor: Actor, @Param("id") id: string, @Query("city") city: unknown, @Query("at") at: unknown) {
    return this.home.preview(actor, uuid("id", id), text("city", city, 80), moment("at", at) ?? new Date());
  }

  @Post(":id")
  @HttpCode(200)
  save(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.home.save(actor, uuid("id", id), int("revision", body?.revision, 1, 1e9, true)!, layout(body));
  }

  @Post(":id/publish")
  @HttpCode(200)
  publish(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    const at = moment("at", body?.at);
    if (at && at.getTime() <= Date.now()) invalid("That time is over. Choose a later one, or publish now");
    if (at && at.getTime() > Date.now() + 366 * 86_400_000) invalid("Choose a time within a year");
    return this.home.publish(actor, uuid("id", id), int("revision", body?.revision, 1, 1e9, true)!, at);
  }

  @Post(":id/discard")
  @HttpCode(200)
  discard(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.home.discard(actor, uuid("id", id));
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.home.cancel(actor, uuid("id", id));
  }

  @Post(":id/again")
  @HttpCode(200)
  again(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.home.again(actor, uuid("id", id));
  }
}
