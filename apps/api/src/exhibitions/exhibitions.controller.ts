import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, int, oneOf, several, text, timezone, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { ArtworksService } from "../inventory/artworks.service.js";
import { image } from "../inventory/inventory.controller.js";
import { pageNumber } from "../presence/presence.controller.js";
import { parseCopy } from "../sales/availability.js";
import { ExhibitionsService, type ShowInput } from "./exhibitions.service.js";
import { PublicShowsService } from "./public-shows.service.js";

type Json = Record<string, unknown> | undefined;

function dates(body: Json) {
  const starts_on = calendarDay("starts_on", body?.starts_on);
  const ends_on = calendarDay("ends_on", body?.ends_on);
  if (ends_on < starts_on) invalid("ends_on must not be before starts_on");
  return { title: text("title", body?.title, 200, true)!, starts_on, ends_on };
}

function details(body: Json): ShowInput {
  const main = dates(body);
  const preview_on = body?.preview_on ? calendarDay("preview_on", body.preview_on) : null;
  if (preview_on && preview_on > main.starts_on) invalid("preview_on must not be after starts_on");
  const opening_at = text("opening_at", body?.opening_at, 16);
  if (opening_at && (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(opening_at) || !calendarDay("opening_at", opening_at.slice(0, 10)))) invalid("opening_at must be a day and time");
  return {
    ...main,
    preview_on,
    opening_at,
    curator: text("curator", body?.curator, 200),
    statement: text("statement", body?.statement, 10_000),
    credits: text("credits", body?.credits, 2000),
    place_id: text("place_id", body?.place_id, 60),
    venue_name: text("venue_name", body?.venue_name, 200),
    venue_address: text("venue_address", body?.venue_address, 500),
    venue_city: text("venue_city", body?.venue_city, 80),
    venue_timezone: timezone("venue_timezone", body?.venue_timezone),
  };
}

/** S-EXH-02 (bible: /v1/exhibitions). */
@Controller("v1/exhibitions")
@UseGuards(AuthGuard)
export class ExhibitionsController {
  constructor(
    private readonly shows: ExhibitionsService,
    private readonly media: ArtworksService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor) {
    return this.shows.list(actor);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.shows.create(actor, dates(body));
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.shows.get(actor, uuid("id", id));
  }

  @Put(":id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.shows.update(actor, uuid("id", id), int("version", body?.version, 1, 2 ** 31 - 1, true)!, details(body));
  }

  @Post(":id/works")
  add(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.shows.addWork(actor, uuid("id", id), uuid("artwork_id", body?.artwork_id), parseCopy("copy", body?.copy || "1"));
  }

  @Post(":id/works/several")
  @HttpCode(200)
  addSeveral(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.shows.addWorks(actor, uuid("id", id), several(body?.ids));
  }

  @Delete(":id/works/:edition")
  remove(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("edition") edition: string) {
    return this.shows.removeWork(actor, uuid("id", id), uuid("edition", edition));
  }

  @Post(":id/works/:edition/move")
  @HttpCode(200)
  move(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("edition") edition: string, @Body() body: Json) {
    return this.shows.moveWork(actor, uuid("id", id), uuid("edition", edition), oneOf("to", body?.to, ["up", "down"] as const) === "up");
  }

  @Post(":id/media/presign")
  @HttpCode(200)
  presign(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.media.presign(actor, "show", uuid("id", id));
  }

  @Post(":id/media")
  addImage(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.media.addImage(actor, "show", uuid("id", id), image(body));
  }

  @Post(":id/:action")
  @HttpCode(200)
  act(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("action") action: string) {
    const what = oneOf("action", action, ["publish", "unpublish", "cancel"] as const);
    return what === "cancel" ? this.shows.cancel(actor, uuid("id", id)) : this.shows.setPublished(actor, uuid("id", id), what === "publish");
  }
}

/** S-PUB-08 and S-PUB-09 (bible: GET /v1/shows). A show that closes or is cancelled leaves at once, so nothing is cached. */
@Controller("v1/public")
export class PublicShowsController {
  constructor(private readonly shows: PublicShowsService) {}

  @Get("shows")
  @Header("Cache-Control", "no-store")
  calendar(@Query() q: Record<string, unknown>) {
    return this.shows.calendar({ city: text("city", q.city, 80), on: q.on ? calendarDay("on", q.on) : null, past: q.past === "1", page: pageNumber(q.page) });
  }

  @Get("shows/:slug")
  @Header("Cache-Control", "no-store")
  show(@Param("slug") slug: string) {
    return this.shows.show(slug);
  }

  @Get("galleries/:slug/shows")
  @Header("Cache-Control", "no-store")
  gallery(@Param("slug") slug: string) {
    return this.shows.gallery(slug);
  }
}
