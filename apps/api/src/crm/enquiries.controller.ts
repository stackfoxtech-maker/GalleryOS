import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { oneOf, phone, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { normalizeCode } from "../linkhub/code.js";
import { EnquiriesService, NOTICE_VERSION, STAGES } from "./enquiries.service.js";

type Body = Record<string, unknown> | undefined;

/** POST /v1/enquiries from a public page (§27.5), and the gallery's inbox (S-CRM-03). */
@Controller("v1/enquiries")
export class EnquiriesController {
  constructor(private readonly enquiries: EnquiriesService) {}

  @Post()
  @UseGuards(UserGuard)
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    if (body?.share_contact !== true) invalid("share_contact must be true: the gallery needs your contact details to answer");
    if (body?.notice_version !== NOTICE_VERSION) invalid(`notice_version must be ${NOTICE_VERSION}; reload the page`);
    const several = body?.artworks;
    if (several !== undefined && (!Array.isArray(several) || several.length < 1 || several.length > 20)) invalid("artworks must be a list of 1 to 20 works");
    const artworks = Array.isArray(several) ? [...new Set(several.map((a) => text("artworks", a, 200, true)!))] : [text("artwork", body?.artwork, 200, !body?.gallery)].filter((a) => a !== null);
    return this.enquiries.create(actor.userId!, {
      artworks,
      gallery: artworks.length ? null : text("gallery", body?.gallery, 200),
      name: text("name", body?.name, 200, true)!,
      phone: phone("phone", body?.phone),
      message: text("message", body?.message, 2000, true)!,
      via: typeof body?.via === "string" ? normalizeCode(body.via) : null, // attribution only: a bad code is dropped
      waitlist: body?.waitlist === true,
    });
  }

  @Get()
  @UseGuards(AuthGuard)
  list(@CurrentActor() actor: Actor, @Query("stage") stage: unknown, @Query("before") before: unknown) {
    return this.enquiries.list(actor, {
      stage: stage ? oneOf("stage", stage, STAGES) : null,
      before: before ? uuid("before", before) : null,
    });
  }

  @Get(":id")
  @UseGuards(AuthGuard)
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.enquiries.get(actor, uuid("id", id));
  }

  @Patch(":id")
  @UseGuards(AuthGuard)
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    if (body?.replied !== undefined && body.replied !== true) invalid("replied can only be true");
    const stage = body?.stage === undefined ? undefined : oneOf("stage", body.stage, STAGES);
    if (!stage && !body?.replied) invalid("Send stage or replied");
    return this.enquiries.update(actor, uuid("id", id), { stage, replied: body?.replied === true });
  }
}
