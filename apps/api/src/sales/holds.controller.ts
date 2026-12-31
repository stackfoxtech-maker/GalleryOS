import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { day, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { parseCopy } from "./availability.js";
import { HoldsService } from "./holds.service.js";

type Body = Record<string, unknown> | undefined;
const MAX_DAYS = 90;

/** S-SAL-01 (bible: /v1/holds create, extend, release). */
@Controller("v1")
@UseGuards(AuthGuard)
export class HoldsController {
  constructor(private readonly holds: HoldsService) {}

  @Get("holds")
  list(@CurrentActor() actor: Actor, @Query("past") past: unknown, @Query("artwork_id") artworkId: unknown) {
    return this.holds.list(actor, { past: Boolean(past), artworkId: artworkId ? uuid("artwork_id", artworkId) : null });
  }

  @Post("holds")
  place(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.holds.place(actor, {
      artworkId: uuid("artwork_id", body?.artwork_id),
      contactId: uuid("contact_id", body?.contact_id),
      until: day("until", body?.until, MAX_DAYS),
      note: text("note", body?.note, 1000),
      skipWaitlist: body?.skip_waitlist === true,
      copy: body?.copy ? parseCopy("copy", body.copy) : null,
    });
  }

  @Post("holds/:id/extend")
  @HttpCode(200)
  extend(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.holds.extend(actor, uuid("id", id), day("until", body?.until, MAX_DAYS));
  }

  @Post("holds/:id/release")
  @HttpCode(200)
  release(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.holds.release(actor, uuid("id", id));
  }

  @Post("waitlist")
  join(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.holds.joinWaitlist(actor, uuid("artwork_id", body?.artwork_id), uuid("contact_id", body?.contact_id));
  }

  @Delete("waitlist/:id")
  leave(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.holds.leaveWaitlist(actor, uuid("id", id));
  }
}
