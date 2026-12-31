import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { int, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { FeedService } from "../posts/feed.service.js";
import { pageNumber } from "../presence/presence.controller.js";
import { SavesService } from "./saves.service.js";

type Json = Record<string, unknown> | undefined;

/** S-ACC-02 (bible: GET /v1/me/saves). Works go by their public address. */
@Controller("v1/me")
@UseGuards(UserGuard)
export class SavesController {
  constructor(
    private readonly saves: SavesService,
    private readonly feed: FeedService,
  ) {}

  @Get("saves")
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("board") board: unknown, @Query("page") page: unknown) {
    return this.saves.list(actor, !board ? null : board === "none" ? "none" : uuid("board", board), pageNumber(page));
  }

  @Get("saves/slugs")
  @Header("Cache-Control", "no-store")
  slugs(@CurrentActor() actor: Actor) {
    return this.saves.slugs(actor);
  }

  @Get("saves/posts")
  @Header("Cache-Control", "no-store")
  posts(@CurrentActor() actor: Actor, @Query("page") page: unknown) {
    return this.feed.savedPosts(actor, pageNumber(page));
  }

  /** What left the site and can no longer be shown. */
  @Delete("saves")
  removeGone(@CurrentActor() actor: Actor) {
    return this.saves.removeGone(actor);
  }

  @Put("saves/:slug")
  save(@CurrentActor() actor: Actor, @Param("slug") slug: string) {
    return this.saves.save(actor, slug);
  }

  @Patch("saves/:slug")
  change(@CurrentActor() actor: Actor, @Param("slug") slug: string, @Body() body: Json) {
    return this.saves.change(actor, slug, { board: body?.board ? uuid("board", body.board) : null, note: text("note", body?.note, 500) });
  }

  @Delete("saves/:slug")
  remove(@CurrentActor() actor: Actor, @Param("slug") slug: string) {
    return this.saves.remove(actor, slug);
  }

  @Post("boards")
  createBoard(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.saves.createBoard(actor, text("name", body?.name, 80, true)!);
  }

  @Patch("boards/:id")
  renameBoard(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.saves.renameBoard(actor, uuid("id", id), text("name", body?.name, 80, true)!);
  }

  @Delete("boards/:id")
  deleteBoard(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.saves.deleteBoard(actor, uuid("id", id));
  }

  @Post("boards/:id/share")
  share(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.saves.share(actor, uuid("id", id), int("days", body?.days, 1, 90, true)!);
  }

  @Delete("boards/:id/share")
  unshare(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.saves.unshare(actor, uuid("id", id));
  }
}

@Controller("v1/public/boards")
export class PublicBoardsController {
  constructor(private readonly saves: SavesService) {}

  @Get(":token")
  @Header("Cache-Control", "no-store")
  board(@Param("token") token: string) {
    return this.saves.shared(token);
  }
}
