import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { ArtistsService, type ArtistInput } from "./artists.service.js";
import {
  AI_DECLARATIONS,
  ArtworksService,
  CATEGORIES,
  EXPORT_RESTRICTIONS,
  IMAGE_RIGHTS,
  IMAGE_ROLES,
  OWNERSHIPS,
  PRICE_VISIBILITIES,
  STATUSES,
  type ArtworkInput,
  type BulkChange,
  type ImageFacts,
  type NewImage,
} from "./artworks.service.js";

type Body = Record<string, unknown> | undefined;
const MAX_MM = 100_000; // 100 m
const MAX_MINOR = 1e15;

function artist(body: Body): ArtistInput {
  return {
    name: text("name", body?.name, 200, true)!,
    birth_year: int("birth_year", body?.birth_year, 1000, 2100),
    bio: text("bio", body?.bio, 5000),
  };
}

export function artwork(body: Body): ArtworkInput {
  const inventoryNo = text("inventory_no", body?.inventory_no, 40);
  if (inventoryNo && !/^[\w./-]+$/.test(inventoryNo)) invalid("inventory_no may hold letters, digits and . / - _");
  return {
    artist_id: uuid("artist_id", body?.artist_id),
    inventory_no: inventoryNo,
    title: text("title", body?.title, 300, true)!,
    year_made: int("year_made", body?.year_made, 1000, 2100),
    medium: text("medium", body?.medium, 300),
    about: text("about", body?.about, 10_000),
    category: oneOf("category", body?.category, CATEGORIES, "other"),
    height_mm: int("height_mm", body?.height_mm, 1, MAX_MM),
    width_mm: int("width_mm", body?.width_mm, 1, MAX_MM),
    depth_mm: int("depth_mm", body?.depth_mm, 1, MAX_MM),
    framed_height_mm: int("framed_height_mm", body?.framed_height_mm, 1, MAX_MM),
    framed_width_mm: int("framed_width_mm", body?.framed_width_mm, 1, MAX_MM),
    framed_depth_mm: int("framed_depth_mm", body?.framed_depth_mm, 1, MAX_MM),
    provenance: text("provenance", body?.provenance, 10_000),
    exhibition_history: text("exhibition_history", body?.exhibition_history, 10_000),
    history_public: body?.history_public === true || body?.history_public === "true",
    edition_size: int("edition_size", body?.edition_size, 1, 100_000) ?? 1,
    status: oneOf("status", body?.status, [...STATUSES, "on_hold"] as const, "draft"),
    ownership: oneOf("ownership", body?.ownership, OWNERSHIPS, "owned"),
    retail_price_minor: body?.retail_price_minor === undefined ? undefined : int("retail_price_minor", body.retail_price_minor, 0, MAX_MINOR),
    cost_price_minor: body?.cost_price_minor === undefined ? undefined : int("cost_price_minor", body.cost_price_minor, 0, MAX_MINOR),
    price_visibility: oneOf("price_visibility", body?.price_visibility, PRICE_VISIBILITIES, "on_request"),
    ai_declaration: oneOf("ai_declaration", body?.ai_declaration, AI_DECLARATIONS, "none"),
    is_resale: body?.is_resale === undefined ? undefined : body.is_resale === true || body.is_resale === "true",
    export_restriction: body?.export_restriction === undefined ? undefined : oneOf("export_restriction", body.export_restriction, EXPORT_RESTRICTIONS),
  };
}

export function image(body: Body): NewImage {
  const sha256 = typeof body?.sha256 === "string" ? body.sha256.toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(sha256)) invalid("sha256 must be 64 hex characters");
  return {
    public_id: text("public_id", body?.public_id, 200, true)!,
    version: String(int("version", body?.version, 1, Number.MAX_SAFE_INTEGER, true)),
    signature: text("signature", body?.signature, 64, true)!,
    width: int("width", body?.width, 1, 100_000),
    height: int("height", body?.height, 1, 100_000),
    sha256,
    alt_text: text("alt_text", body?.alt_text, 500),
    credit: text("credit", body?.credit, 300),
  };
}

/** What is said about a picture; what the form does not send stays as it is. */
export function imageFacts(body: Body): ImageFacts {
  const ends = body?.rights_expires_on;
  return {
    alt_text: text("alt_text", body?.alt_text, 500),
    credit: text("credit", body?.credit, 300),
    role: body?.role === undefined ? undefined : oneOf("role", body.role, IMAGE_ROLES),
    visibility: body?.visibility === undefined ? undefined : oneOf("visibility", body.visibility, ["public", "private"] as const),
    rights_status: body?.rights_status === undefined ? undefined : oneOf("rights_status", body.rights_status, IMAGE_RIGHTS),
    rights_expires_on: ends === undefined ? undefined : ends ? calendarDay("rights_expires_on", ends) : null,
  };
}

/** S-ART-01/02 (bible: /v1/artists). */
@Controller("v1/artists")
@UseGuards(AuthGuard)
export class ArtistsController {
  constructor(private readonly artists: ArtistsService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query("q") q: unknown) {
    return this.artists.list(actor, text("q", q, 100));
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.artists.create(actor, artist(body));
  }

  @Get(":id")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.artists.get(actor, uuid("id", id));
  }

  @Put(":id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.artists.update(actor, uuid("id", id), artist(body));
  }

  @Put(":id/identity")
  join(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.artists.join(actor, uuid("id", id), body?.identity_id ? uuid("identity_id", body.identity_id) : null);
  }
}

/** S-INV-01 to 04 (bible: /v1/artworks, /v1/media). */
@Controller("v1")
@UseGuards(AuthGuard)
export class ArtworksController {
  constructor(private readonly works: ArtworksService) {}

  @Get("artworks")
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("q") q: unknown, @Query("status") status: unknown, @Query("before") before: unknown, @Query("place") place: unknown) {
    return this.works.list(actor, {
      q: text("q", q, 100),
      status: status ? oneOf("status", status, [...STATUSES, "on_hold", "returned", "archived"] as const) : null,
      before: before ? uuid("before", before) : null,
      place: !place || place === "out" ? (place ? "out" : null) : uuid("place", place),
    });
  }

  @Post("artworks")
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.works.create(actor, artwork(body));
  }

  @Get("artworks/:id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.works.get(actor, uuid("id", id));
  }

  @Get("artworks/:id/history")
  @Header("Cache-Control", "no-store")
  history(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.works.history(actor, uuid("id", id));
  }

  @Put("artworks/:id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.works.update(actor, uuid("id", id), int("version", body?.version, 1, 2 ** 31 - 1, true)!, artwork(body));
  }

  @Post("artworks/:id/publish")
  @HttpCode(200)
  publish(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.works.setPublished(actor, uuid("id", id), true);
  }

  /** Up to a page of the list at a time. */
  @Post("artworks/bulk")
  @HttpCode(200)
  bulk(@CurrentActor() actor: Actor, @Body() body: Body) {
    if (!Array.isArray(body?.ids) || !body.ids.length || body.ids.length > 50) invalid("ids must be a list of 1 to 50");
    const change: BulkChange = {
      status: body.status ? oneOf("status", body.status, STATUSES) : null,
      price_visibility: body.price_visibility ? oneOf("price_visibility", body.price_visibility, PRICE_VISIBILITIES) : null,
      price: body.price_percent ? { percent: int("price_percent", body.price_percent, -90, 1000, true)! } : body.price_minor ? { set: int("price_minor", body.price_minor, 0, MAX_MINOR, true)! } : null,
      published: body.published === undefined || body.published === null ? null : body.published === true,
      archive: body.archive === true,
    };
    if (Object.values(change).every((v) => v === null || v === false) && change.published === null) invalid("Choose something to change");
    return this.works.bulk(actor, [...new Set(body.ids.map((v: unknown) => uuid("ids", v)))], change, body.dry_run === true);
  }

  @Post("artworks/:id/archive")
  @HttpCode(200)
  archive(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.works.setArchived(actor, uuid("id", id), true);
  }

  @Post("artworks/:id/restore")
  @HttpCode(200)
  restore(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.works.setArchived(actor, uuid("id", id), false);
  }

  @Post("artworks/:id/unpublish")
  @HttpCode(200)
  unpublish(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.works.setPublished(actor, uuid("id", id), false);
  }

  @Post("artworks/:id/media/presign")
  @HttpCode(200)
  presign(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.works.presign(actor, "artwork", uuid("id", id));
  }

  @Post("artworks/:id/media")
  addImage(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.works.addImage(actor, "artwork", uuid("id", id), { ...image(body), role: imageFacts(body).role });
  }

  @Put("media/:id")
  updateImage(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.works.updateImage(actor, uuid("id", id), imageFacts(body));
  }

  @Put("media/:id/file")
  replaceImage(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.works.replaceImage(actor, uuid("id", id), image(body));
  }

  @Post("media/:id/move")
  @HttpCode(200)
  moveImage(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.works.moveImage(actor, uuid("id", id), oneOf("to", body?.to, ["first", "earlier", "later"] as const));
  }

  @Delete("media/:id")
  remove(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.works.removeImage(actor, uuid("id", id));
  }
}

/** S-PUB-03 public artwork page. Bible: GET /v1/artworks/{slug}; under /v1/public so it never meets the console route. */
@Controller("v1/public/artworks")
export class PublicArtworksController {
  constructor(private readonly works: ArtworksService) {}

  @Get(":slug")
  @Header("Cache-Control", "no-store") // a hidden price or an unpublish must take effect at once
  get(@Param("slug") slug: string) {
    if (!/^[a-z0-9-]{1,60}$/.test(slug)) invalid("not a work address");
    return this.works.publicWork(slug);
  }
}
