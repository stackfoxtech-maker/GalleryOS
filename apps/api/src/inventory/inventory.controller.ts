import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor, VisitorGuard } from "../auth/auth.guard.js";
import { MOVES, MovementsService } from "./movements.service.js";
import { calendarDay, int, oneOf, pastDay, several, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { BOT } from "../linkhub/short-links.service.js";
import { ArtistsService, ENTRY_KINDS, REPRESENTATIONS, type ArtistInput } from "./artists.service.js";
import {
  AI_DECLARATIONS,
  ArtworksService,
  CATEGORIES,
  EXPORT_RESTRICTIONS,
  IMAGE_RIGHTS,
  IMAGE_ROLES,
  OWNERSHIPS,
  PRICE_VISIBILITIES,
  STATUSES, STYLES, SUBJECTS,
  WORK_SORTS,
  type ArtworkInput,
  type BulkChange,
  type ImageFacts,
  type NewImage,
} from "./artworks.service.js";

type Body = Record<string, unknown> | undefined;
const MAX_MM = 100_000; // 100 m
const MAX_MINOR = 1e15;

/** A web address, typed with or without its https://. */
function address(field: string, value: unknown): string | null {
  const typed = text(field, value, 500);
  if (!typed) return null;
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes(".") || url.username) invalid(`${field} must be a web address`);
  return url!.href;
}

function artist(body: Body): ArtistInput {
  const instagram = text("instagram", body?.instagram, 200)?.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?].*$/, "") || null;
  if (instagram && !/^[A-Za-z0-9._]{1,30}$/.test(instagram)) invalid("instagram must be an Instagram name");
  const input = {
    name: text("name", body?.name, 200, true)!,
    also_known: text("also_known", body?.also_known, 300),
    birth_year: int("birth_year", body?.birth_year, 1000, 2100),
    death_year: int("death_year", body?.death_year, 1000, 2100),
    city: text("city", body?.city, 100),
    bio: text("bio", body?.bio, 5000),
    website: address("website", body?.website),
    instagram,
    representation: oneOf("representation", body?.representation, REPRESENTATIONS, "shown"),
    art_treasure: body?.art_treasure === true,
    notes: text("notes", body?.notes, 5000),
    ...(body?.artist_share_bps !== undefined && { artist_share_bps: int("artist_share_bps", body.artist_share_bps, 0, 10_000) }),
  };
  if (input.birth_year && input.death_year && input.death_year < input.birth_year) invalid("death_year is before birth_year");
  return input;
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
    style: body?.style ? oneOf("style", body.style, STYLES) : null,
    subject: body?.subject ? oneOf("subject", body.subject, SUBJECTS) : null,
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
  constructor(
    private readonly artists: ArtistsService,
    private readonly media: ArtworksService,
  ) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query("q") q: unknown, @Query("representation") representation: unknown) {
    return this.artists.list(actor, text("q", q, 100), representation ? oneOf("representation", representation, REPRESENTATIONS) : null);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.artists.create(actor, artist(body));
  }

  @Get("alike")
  alike(@CurrentActor() actor: Actor) {
    return this.artists.alike(actor);
  }

  @Get(":id")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.artists.get(actor, uuid("id", id));
  }

  @Put(":id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.artists.update(actor, uuid("id", id), artist(body));
  }

  @Post(":id/merge")
  @HttpCode(200)
  merge(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.artists.merge(actor, uuid("id", id), uuid("other_id", body?.other_id));
  }

  @Put(":id/identity")
  join(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.artists.join(actor, uuid("id", id), body?.identity_id ? uuid("identity_id", body.identity_id) : null);
  }

  @Put(":id/contact")
  contact(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.artists.setContact(actor, uuid("id", id), body?.contact_id ? uuid("contact_id", body.contact_id) : null, body?.estate === true);
  }

  @Post(":id/entries")
  addEntry(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.artists.addEntry(actor, uuid("id", id), {
      kind: oneOf("kind", body?.kind, ENTRY_KINDS),
      title: text("title", body?.title, 300, true)!,
      place: text("place", body?.place, 200),
      year: int("year", body?.year, 1000, 2100),
      url: address("url", body?.url),
    });
  }

  @Delete(":id/entries/:entry")
  removeEntry(@CurrentActor() actor: Actor, @Param("id") id: string, @Param("entry") entry: string) {
    return this.artists.removeEntry(actor, uuid("id", id), uuid("entry", entry));
  }

  @Post(":id/media/presign")
  @HttpCode(200)
  presign(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.media.presign(actor, "artist", uuid("id", id));
  }

  @Post(":id/media")
  addImage(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.media.addImage(actor, "artist", uuid("id", id), image(body));
  }
}

/** S-INV-01 to 04 (bible: /v1/artworks, /v1/media). */
@Controller("v1")
@UseGuards(AuthGuard)
export class ArtworksController {
  constructor(
    private readonly works: ArtworksService,
    private readonly movements: MovementsService,
  ) {}

  @Get("artworks")
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query() q: Record<string, unknown>) {
    return this.works.list(actor, {
      q: text("q", q.q, 100),
      status: q.status ? oneOf("status", q.status, [...STATUSES, "on_hold", "returned", "archived"] as const) : null,
      place: !q.place || q.place === "out" ? (q.place ? "out" : null) : uuid("place", q.place),
      category: q.category ? oneOf("category", q.category, CATEGORIES) : null,
      ownership: q.ownership ? oneOf("ownership", q.ownership, OWNERSHIPS) : null,
      public: q.public ? oneOf("public", q.public, ["yes", "no"] as const) === "yes" : null,
      ids: q.ids ? several(String(q.ids).split(",")) : null,
      sort: oneOf("sort", q.sort || "newest", Object.keys(WORK_SORTS) as (keyof typeof WORK_SORTS)[]),
      page: int("page", q.page, 1, 10_000) ?? 1,
    });
  }

  @Post("artworks/move")
  @HttpCode(200)
  move(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.movements.moveSeveral(actor, several(body?.ids), uuid("to_location_id", body?.to_location_id), oneOf("reason", body?.reason, MOVES), pastDay("day", body?.day), text("note", body?.note, 500));
  }

  @Post("artworks")
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.works.create(actor, artwork(body), body?.id ? uuid("id", body.id) : undefined);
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
    const ids = several(body?.ids);
    const change: BulkChange = {
      status: body?.status ? oneOf("status", body.status, STATUSES) : null,
      price_visibility: body?.price_visibility ? oneOf("price_visibility", body.price_visibility, PRICE_VISIBILITIES) : null,
      price: body?.price_percent ? { percent: int("price_percent", body.price_percent, -90, 1000, true)! } : body?.price_minor ? { set: int("price_minor", body.price_minor, 0, MAX_MINOR, true)! } : null,
      published: body?.published === undefined || body.published === null ? null : body.published === true,
      archive: body?.archive === true,
    };
    if (Object.values(change).every((v) => v === null || v === false) && change.published === null) invalid("Choose something to change");
    return this.works.bulk(actor, ids, change, body?.dry_run === true);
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

  /** The visitor's browser opened the page (event artwork_viewed). */
  @Post(":slug/viewed")
  @HttpCode(204)
  @UseGuards(VisitorGuard)
  async viewed(@CurrentActor() actor: Actor, @Param("slug") slug: string, @Headers("user-agent") userAgent = "") {
    if (!/^[a-z0-9-]{1,60}$/.test(slug)) invalid("not a work address");
    if (!BOT.test(userAgent)) await this.works.viewed(actor, slug);
  }
}
