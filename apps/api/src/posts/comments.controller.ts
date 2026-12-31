import { Body, Controller, Delete, Get, Header, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor, UserGuard, VisitorGuard } from "../auth/auth.guard.js";
import { oneOf, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { pageNumber } from "../presence/presence.controller.js";
import { COMMENTS_FROM, CommentsService } from "./comments.service.js";

type Json = Record<string, unknown> | undefined;

/** Comments on posts (bible: GET, POST /v1/posts/{id}/comments). Reading them needs no account. */
@Controller("v1")
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get("public/posts/:id/comments")
  @UseGuards(VisitorGuard)
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Param("id") id: string, @Query("page") page: unknown) {
    return this.comments.list(actor, uuid("id", id), pageNumber(page));
  }

  @Post("posts/:id/comments")
  @UseGuards(UserGuard)
  add(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.comments.add(actor, uuid("id", id), {
      parent_id: body?.parent_id ? uuid("parent_id", body.parent_id) : null,
      name: text("name", body?.name, 60, true)!.replace(/\s+/g, " "),
      body: text("body", body?.body, 1000, true)!,
    });
  }

  @Delete("comments/:id")
  @UseGuards(UserGuard)
  remove(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.comments.remove(actor, uuid("id", id));
  }

  @Put("posts/:id/comments")
  @UseGuards(AuthGuard)
  limit(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.comments.limit(actor, uuid("id", id), oneOf("from", body?.from, COMMENTS_FROM));
  }
}
