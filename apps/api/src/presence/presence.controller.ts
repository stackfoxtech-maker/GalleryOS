import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, email, int, list, oneOf, phone, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { DOCUMENTS, type DocumentKind } from "../platform/rules.js";
import { ClaimService } from "./claim.service.js";
import { DAYS, type Opening } from "./hours.js";
import { ACCESS, ProfileService, type ProfileInput } from "./profile.service.js";
import { PublicService } from "./public.service.js";
import { VerificationService } from "./verification.service.js";

type Json = Record<string, unknown> | undefined;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function objects(field: string, value: unknown, max: number): Record<string, unknown>[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max || value.some((v) => typeof v !== "object" || v === null)) invalid(`${field} must be a list of up to ${max}`);
  return value;
}

export function website(value: unknown): string | null {
  const typed = text("website", value, 200);
  if (!typed) return null;
  const url = URL.parse(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
  if (!url || !url.hostname.includes(".") || url.username) invalid("website must be a web address");
  return url.href;
}

function place(l: Record<string, unknown>): ProfileInput["places"][number] {
  const given = (l.hours ?? {}) as Record<string, unknown>;
  const hours: Opening["hours"] = {};
  for (const day of DAYS) {
    const [open, close] = Array.isArray(given[day]) ? given[day] : [];
    if (!open && !close) continue;
    if (!TIME.test(open) || !TIME.test(close) || open >= close) invalid(`Opening hours need a start before the end (${day})`);
    hours[day] = [open, close];
  }
  const timezone = text("timezone", l.timezone, 60) ?? "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    invalid("timezone is not known");
  }
  return {
    id: l.id ? uuid("place id", l.id) : null,
    name: text("place name", l.name, 100),
    address: text("address", l.address, 500),
    city: text("place city", l.city, 80),
    timezone,
    hours,
    closed: objects("closed", l.closed, 50).map((c) => {
      const from = calendarDay("closed from", c.from);
      const to = c.to ? calendarDay("closed to", c.to) : from;
      if (to < from) invalid("A closure must end on or after its first day");
      return { from, to, reason: text("reason", c.reason, 100) };
    }),
    access: list("access", l.access).map((a) => oneOf("access", a, ACCESS)),
  };
}

function profile(body: Json): ProfileInput {
  const handle = text("instagram", body?.instagram, 100)?.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/.*$/, "") ?? null;
  if (handle && !/^[\w.]{1,30}$/.test(handle)) invalid("instagram must be an account name");
  const highlights = objects("highlights", (body?.highlights as unknown[] | undefined)?.map((id) => ({ id })), 6).map((h) => uuid("highlights", h.id));
  const name = text("name", body?.name, 100, true)!;
  if (name.length < 2) invalid("name must be at least 2 characters");
  return {
    name,
    city: text("city", body?.city, 80),
    about: text("about", body?.about, 5000),
    phone: phone("phone", body?.phone),
    email: email("email", body?.email),
    website: website(body?.website),
    whatsapp: phone("whatsapp", body?.whatsapp),
    instagram: handle,
    specialisms: list("specialisms", body?.specialisms),
    by_appointment: body?.by_appointment === true,
    places: objects("places", body?.places, 10).map(place),
    highlights: [...new Set(highlights)],
    cover_alt: text("cover_alt", body?.cover_alt, 500),
  };
}

/** S-MKT-04 (bible: /v1/gallery-profile). */
@Controller("v1/gallery-profile")
@UseGuards(AuthGuard)
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  get(@CurrentActor() actor: Actor) {
    return this.profiles.get(actor);
  }

  @Get("preview")
  preview(@CurrentActor() actor: Actor) {
    return this.profiles.preview(actor);
  }

  @Put()
  save(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.profiles.save(actor, int("version", body?.version, 1, 2 ** 31 - 1, true)!, profile(body));
  }

  @Post("submit")
  @HttpCode(200)
  submit(@CurrentActor() actor: Actor) {
    return this.profiles.move(actor, "pending_review");
  }

  @Post("withdraw")
  @HttpCode(200)
  withdraw(@CurrentActor() actor: Actor) {
    return this.profiles.move(actor, "draft");
  }

  @Post("media/presign")
  @HttpCode(200)
  presign(@CurrentActor() actor: Actor) {
    return this.profiles.presign(actor);
  }

  /** Records an upload as the cover or logo; without one, takes the picture off. */
  @Put(":kind")
  picture(@CurrentActor() actor: Actor, @Param("kind") kind: string, @Body() body: Json) {
    const upload = body?.public_id
      ? { public_id: text("public_id", body.public_id, 200, true)!, version: String(int("version", body.version, 1, Number.MAX_SAFE_INTEGER, true)), signature: text("signature", body.signature, 64, true)! }
      : null;
    return this.profiles.setPicture(actor, oneOf("kind", kind, ["cover", "logo"] as const), upload);
  }
}

/** §11.2, the gallery's side. */
@Controller("v1/verification")
@UseGuards(AuthGuard)
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get()
  get(@CurrentActor() actor: Actor) {
    return this.verification.get(actor);
  }

  /** The file as base64, up to 3 MB. */
  @Post("documents")
  add(@CurrentActor() actor: Actor, @Body() body: Json) {
    const { kind, name, data } = upload(body);
    return this.verification.addDocument(actor, kind, name, data);
  }

  @Delete("documents/:id")
  remove(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.verification.removeDocument(actor, uuid("id", id));
  }

  @Post("submit")
  @HttpCode(200)
  submit(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.verification.submit(actor, text("note", body?.note, 2000));
  }
}

/** A document sent as {kind, file_name, content}. */
function upload(body: Json) {
  const kind = oneOf("kind", body?.kind, Object.keys(DOCUMENTS) as DocumentKind[]);
  const data = Buffer.from(typeof body?.content === "string" ? body.content : "", "base64");
  if (!data.length || data.length > 3 * 1024 * 1024) invalid("Choose a file of up to 3 MB");
  return { kind, name: text("file_name", body?.file_name, 200, true)!, data };
}

/** S-PUB-20 (bible: POST /v1/listings/{id}/claim), by the gallery that wants the listing. */
@Controller("v1/listings/:slug/claim")
@UseGuards(AuthGuard)
export class ClaimsController {
  constructor(private readonly claims: ClaimService) {}

  @Get()
  get(@CurrentActor() actor: Actor, @Param("slug") slug: string) {
    return this.claims.get(actor, address(slug));
  }

  @Post()
  @HttpCode(200)
  submit(@CurrentActor() actor: Actor, @Param("slug") slug: string, @Body() body: Json) {
    return this.claims.submit(actor, address(slug), text("note", body?.note, 2000));
  }

  @Post("documents")
  add(@CurrentActor() actor: Actor, @Param("slug") slug: string, @Body() body: Json) {
    const { kind, name, data } = upload(body);
    return this.claims.addDocument(actor, address(slug), kind, name, data);
  }

  @Delete("documents/:id")
  remove(@CurrentActor() actor: Actor, @Param("slug") slug: string, @Param("id") id: string) {
    return this.claims.removeDocument(actor, address(slug), uuid("id", id));
  }

  @Post("withdraw")
  @HttpCode(200)
  withdraw(@CurrentActor() actor: Actor, @Param("slug") slug: string) {
    return this.claims.withdraw(actor, address(slug));
  }
}

function address(slug: string): string {
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) invalid("not an address");
  return slug;
}

export const pageNumber = (value: unknown) => int("page", value, 1, 1000) ?? 1;

/** S-PUB-05 (bible: GET /v1/galleries/{slug} and tab endpoints); under /v1/public like the artwork page. */
@Controller("v1/public/galleries")
export class PublicGalleriesController {
  constructor(
    private readonly pages: PublicService,
    private readonly claims: ClaimService,
  ) {}

  @Get(":slug")
  @Header("Cache-Control", "no-store") // a suspension or a hidden price must take effect at once
  get(@Param("slug") slug: string) {
    return this.pages.galleryPage(address(slug));
  }

  /** §9.3 "one-click removal request", for an unclaimed listing; no account needed. */
  @Post(":slug/removal")
  @HttpCode(200)
  removal(@Param("slug") slug: string, @Body() body: Json) {
    return this.claims.requestRemoval(address(slug), email("email", body?.email), text("reason", body?.reason, 1000));
  }

  @Get(":slug/works")
  @Header("Cache-Control", "no-store")
  works(@Param("slug") slug: string, @Query("page") page: unknown) {
    return this.pages.galleryWorks(address(slug), pageNumber(page));
  }

  @Get(":slug/artists")
  @Header("Cache-Control", "no-store")
  artists(@Param("slug") slug: string) {
    return this.pages.galleryArtists(address(slug));
  }
}

/** S-PUB-07 (bible: GET /v1/artists/{slug}). */
@Controller("v1/public/artists")
export class PublicArtistsController {
  constructor(private readonly pages: PublicService) {}

  @Get(":slug")
  @Header("Cache-Control", "no-store")
  get(@Param("slug") slug: string, @Query("page") page: unknown) {
    return this.pages.artistPage(address(slug), pageNumber(page));
  }
}
