import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, Post, Put, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { oneOf, text, uuid } from "../common/input.js";
import { invalid, Problem } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { normalizeCode } from "./code.js";
import { ABOUT, LANGUAGES, LinksService, RIGHTS, ROLES, VISIBILITIES, type About, type LinkDetails } from "./links.service.js";
import { BOT } from "./short-links.service.js";

type Json = Record<string, unknown> | undefined;

function details(body: Json): LinkDetails {
  const role = oneOf("role", body?.role, ROLES);
  const visibility = oneOf("visibility", body?.visibility, VISIBILITIES);
  if (role === "internal" && visibility !== "private") invalid("An internal link can only be private");
  const captions = body?.captions === undefined ? undefined : text("captions", body.captions, 200_000);
  if (captions && !/^\uFEFF?WEBVTT\b/.test(captions)) invalid("captions must be a WebVTT file (.vtt)");
  return {
    role,
    visibility,
    title: text("title", body?.title, 200, true)!,
    caption: text("caption", body?.caption, 1000),
    language: body?.language ? oneOf("language", body.language, LANGUAGES) : null,
    transcript: text("transcript", body?.transcript, 20_000),
    captions,
    cover_media_id: body?.cover_media_id ? uuid("cover_media_id", body.cover_media_id) : null,
    rights_basis: oneOf("rights_basis", body?.rights_basis, RIGHTS),
  };
}

function about(value: string): About {
  if (!Object.hasOwn(ABOUT, value)) throw new Problem(404, "not_found", "Not found");
  return value as About;
}

/** S-LNK-01 (bible: /v1/artworks/{id}/links); the same for /v1/artists and /v1/exhibitions. */
@Controller("v1")
@UseGuards(AuthGuard)
export class LinksController {
  constructor(private readonly links: LinksService) {}

  @Get(":about/:id/links")
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Param("about") of: string, @Param("id") id: string) {
    return this.links.list(actor, about(of), uuid("id", id));
  }

  @Post(":about/:id/links/presign")
  @HttpCode(200)
  presign(@CurrentActor() actor: Actor, @Param("about") of: string, @Param("id") id: string) {
    return this.links.presign(actor, about(of), uuid("id", id));
  }

  /** An address in `url`, or the proof of an upload in `file`. */
  @Post(":about/:id/links")
  add(@CurrentActor() actor: Actor, @Param("about") of: string, @Param("id") value: string, @Body() body: Json) {
    const [kind, id] = [about(of), uuid("id", value)];
    const file = body?.file as Json;
    if (!file) return this.links.addAddress(actor, kind, id, text("url", body?.url, 2000, true)!, details(body));
    const upload = {
      kind: oneOf("file.kind", file.kind, ["video", "audio"] as const),
      public_id: text("file.public_id", file.public_id, 300, true)!,
      version: String(file.version ?? ""),
      signature: text("file.signature", file.signature, 100, true)!,
    };
    return this.links.addFile(actor, kind, id, upload, details(body));
  }

  @Put("links/:id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.links.update(actor, uuid("id", id), details(body));
  }

  @Post("links/:id/move")
  @HttpCode(200)
  move(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.links.move(actor, uuid("id", id), oneOf("to", body?.to, ["up", "down"] as const) === "up");
  }

  @Post("links/:id/withdraw")
  @HttpCode(200)
  withdraw(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.links.withdraw(actor, uuid("id", id), true);
  }

  @Post("links/:id/permit")
  @HttpCode(200)
  permit(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.links.withdraw(actor, uuid("id", id), false);
  }

  @Delete("links/:id")
  remove(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.links.remove(actor, uuid("id", id));
  }
}

/** Public: a visitor to a story page started something. */
@Controller("v1/story")
export class PlayedController {
  constructor(private readonly links: LinksService) {}

  @Post(":code/played")
  @HttpCode(204)
  async played(@Param("code") value: string, @Body() body: Json, @Headers("user-agent") userAgent = "") {
    const code = normalizeCode(value);
    if (code) await this.links.played(code, uuid("link", body?.link), BOT.test(userAgent));
  }
}
