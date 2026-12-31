import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor, UserGuard, VisitorGuard } from "../auth/auth.guard.js";
import { int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { AI_DECLARATIONS, ArtworksService } from "../inventory/artworks.service.js";
import { image } from "../inventory/inventory.controller.js";
import { pageNumber } from "../presence/presence.controller.js";
import { FeedService, FOLLOWED, REACTIONS, TABS } from "./feed.service.js";
import { POST_TYPES, PostsService } from "./posts.service.js";

type Json = Record<string, unknown> | undefined;

/** S-MKT-07 (bible: /v1/posts). */
@Controller("v1/posts")
@UseGuards(AuthGuard)
export class PostsController {
  constructor(
    private readonly posts: PostsService,
    private readonly media: ArtworksService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("status") status: unknown) {
    return this.posts.list(actor, oneOf("status", status, ["draft", "live", "held", "removed"] as const, "live"));
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Json) {
    if (Boolean(body?.artwork_id) === Boolean(body?.show_id)) invalid("Start from one work or one show");
    return this.posts.create(actor, { artwork_id: body?.artwork_id ? uuid("artwork_id", body.artwork_id) : null, show_id: body?.show_id ? uuid("show_id", body.show_id) : null });
  }

  /** FED-008: the posts that publishing makes by itself. */
  @Get("automatic")
  @Header("Cache-Control", "no-store")
  automatic(@CurrentActor() actor: Actor) {
    return this.posts.automatic(actor);
  }

  @Put("automatic")
  setAutomatic(@CurrentActor() actor: Actor, @Body() body: Json) {
    if (typeof body?.on !== "boolean") invalid("on must be true or false");
    return this.posts.setAutomatic(actor, body!.on as boolean);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.posts.get(actor, uuid("id", id));
  }

  @Put(":id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.posts.update(actor, uuid("id", id), int("version", body?.version, 1, 2 ** 31 - 1, true)!, {
      type: oneOf("type", body?.type, POST_TYPES),
      body: text("body", body?.body, 2200),
      show_id: body?.show_id ? uuid("show_id", body.show_id) : null,
      ai_declaration: oneOf("ai_declaration", body?.ai_declaration, AI_DECLARATIONS, "none"),
    });
  }

  @Delete(":id")
  remove(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.posts.remove(actor, uuid("id", id));
  }

  @Post(":id/publish")
  @HttpCode(200)
  publish(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.posts.publish(actor, uuid("id", id));
  }

  @Put(":id/works/:artwork")
  tag(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("artwork") artwork: string) {
    return this.posts.tag(actor, uuid("id", id), uuid("artwork", artwork), true);
  }

  @Delete(":id/works/:artwork")
  untag(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("artwork") artwork: string) {
    return this.posts.tag(actor, uuid("id", id), uuid("artwork", artwork), false);
  }

  @Post(":id/media/presign")
  @HttpCode(200)
  presign(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.media.presign(actor, "post", uuid("id", id));
  }

  @Post(":id/media")
  addImage(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.media.addImage(actor, "post", uuid("id", id), image(body));
  }
}

/** "1798691789522.10.<id>": when the feed was opened, how many posts came before this page, and for "For you" the saved order. */
function cursor(value: unknown) {
  if (!value) return null;
  const [opened, before, order] = String(value).split(".");
  const [at, offset] = [Number(opened), Number(before)];
  if (!Number.isInteger(offset) || offset < 0 || offset > 5000 || !(at > 0) || Number.isNaN(new Date(at).getTime())) invalid("cursor is not valid");
  return { at: new Date(at), offset, order: order ? uuid("cursor", order) : null };
}

/** S-PUB-14 and S-PUB-15 (bible: GET /v1/feed, GET /v1/posts/{id}). A removed post leaves at once, so nothing is cached. */
@Controller("v1/public")
@UseGuards(VisitorGuard)
export class PublicFeedController {
  constructor(private readonly feed: FeedService) {}

  @Get("feed")
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query() q: Record<string, unknown>) {
    return this.feed.feed(actor, { tab: oneOf("tab", q.tab, TABS, "foryou"), city: text("city", q.city, 80), no_ai: q.no_ai === "1", cursor: cursor(q.cursor) });
  }

  @Get("posts/:id")
  @Header("Cache-Control", "no-store")
  post(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.feed.post(actor, uuid("id", id));
  }

  @Get("galleries/:slug/posts")
  @Header("Cache-Control", "no-store")
  gallery(@CurrentActor() actor: Actor, @Param("slug") slug: string, @Query("page") page: unknown) {
    return this.feed.galleryPosts(actor, slug, pageNumber(page));
  }
}

/** What a signed-in person follows, likes and hides (bible: PUT, DELETE /v1/follows/{type}/{id}). Targets go by their public address. */
@Controller("v1")
@UseGuards(UserGuard)
export class FollowsController {
  constructor(private readonly feed: FeedService) {}

  @Get("follows")
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor) {
    return this.feed.following(actor);
  }

  @Get("follows/:type/:slug")
  @Header("Cache-Control", "no-store")
  state(@CurrentActor() actor: Actor, @Param("type") type: string, @Param("slug") slug: string) {
    return this.feed.followState(actor, oneOf("type", type, FOLLOWED), slug);
  }

  @Put("follows/:type/:slug")
  follow(@CurrentActor() actor: Actor, @Param("type") type: string, @Param("slug") slug: string, @Body() body: Json) {
    return this.feed.follow(actor, oneOf("type", type, FOLLOWED), slug, body?.muted === true);
  }

  @Delete("follows/:type/:slug")
  unfollow(@CurrentActor() actor: Actor, @Param("type") type: string, @Param("slug") slug: string) {
    return this.feed.unfollow(actor, oneOf("type", type, FOLLOWED), slug);
  }

  @Put("blocks/:slug")
  block(@CurrentActor() actor: Actor, @Param("slug") slug: string) {
    return this.feed.block(actor, slug, true);
  }

  @Delete("blocks/:slug")
  unblock(@CurrentActor() actor: Actor, @Param("slug") slug: string) {
    return this.feed.block(actor, slug, false);
  }

  @Put("reactions/post/:id/:kind")
  react(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("kind") kind: string) {
    return this.feed.react(actor, uuid("id", id), oneOf("kind", kind, REACTIONS), true);
  }

  @Delete("reactions/post/:id/:kind")
  unreact(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("kind") kind: string) {
    return this.feed.react(actor, uuid("id", id), oneOf("kind", kind, REACTIONS), false);
  }
}
