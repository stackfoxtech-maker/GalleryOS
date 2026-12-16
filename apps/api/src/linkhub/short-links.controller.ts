import { Body, Controller, Get, Header, Headers, Param, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { Problem } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { normalizeCode } from "./code.js";
import { ShortLinksService, TARGET_TYPES, type NewShortLink, type TargetType } from "./short-links.service.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,39}$/; // channel and placement, e.g. "wall" and "label"

function invalid(detail: string): never {
  throw new Problem(400, "invalid_request", "The request is not valid", detail);
}

function target(type: unknown, id: unknown): { targetType: TargetType; targetId: string } {
  if (!TARGET_TYPES.includes(type as TargetType)) invalid(`target_type must be one of ${TARGET_TYPES.join(", ")}`);
  if (typeof id !== "string" || !UUID.test(id)) invalid("target_id must be a UUID");
  return { targetType: type as TargetType, targetId: id.toLowerCase() };
}

function slug(name: string, value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !SLUG.test(value)) invalid(`${name} must be up to 40 lowercase letters, digits, - or _`);
  return value;
}

function code(value: string, notFound: Problem): string {
  const normalized = normalizeCode(value);
  if (!normalized) throw notFound;
  return normalized;
}

/** Console: create and list a record's short links and download their QR codes. */
@Controller("v1/short-links")
@UseGuards(AuthGuard)
export class ShortLinksController {
  constructor(private readonly links: ShortLinksService) {}

  @Post()
  async create(@CurrentActor() actor: Actor, @Body() body: Record<string, unknown> | undefined, @Res({ passthrough: true }) res: Response) {
    const input: NewShortLink = {
      ...target(body?.target_type, body?.target_id),
      channel: slug("channel", body?.channel),
      placement: slug("placement", body?.placement),
    };
    const { link, created } = await this.links.create(actor, input);
    res.status(created ? 201 : 200);
    return link;
  }

  @Get()
  list(@CurrentActor() actor: Actor, @Query("target_type") type: unknown, @Query("target_id") id: unknown) {
    const { targetType, targetId } = target(type, id);
    return this.links.list(actor, targetType, targetId);
  }

  @Get(":code/qr.svg")
  @Header("Content-Type", "image/svg+xml")
  qr(@CurrentActor() actor: Actor, @Param("code") value: string) {
    return this.links.qrSvg(actor, code(value, new Problem(404, "short_link_not_found", "No such short link")));
  }
}

/** Public: what the /s/{code} story page shows (S-PUB-18). */
@Controller("v1/story")
export class StoryController {
  constructor(private readonly links: ShortLinksService) {}

  @Get(":code")
  @Header("Cache-Control", "no-store")
  open(
    @Param("code") value: string,
    @Query("src") src: unknown,
    @Query("e") e: unknown,
    @Query("c") c: unknown,
    @Headers("user-agent") userAgent = "",
  ) {
    const notFound = new Problem(404, "story_not_found", "This code does not lead anywhere");
    return this.links.open(code(value, notFound), src, userAgent, e, c);
  }
}
