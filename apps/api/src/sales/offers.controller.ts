import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { day, int, oneOf, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { parseCopy } from "./availability.js";
import { KINDS } from "./invoices.service.js";
import { OffersService, SIDES, type Acceptance, type Named } from "./offers.service.js";
import { MAX_MINOR } from "./payments.controller.js";

type Body = Record<string, unknown> | undefined;
const MAX_DAYS = 90;

const named = (body: Body): Named => ({
  by: oneOf("by", body?.by, SIDES),
  amount: int("amount_minor", body?.amount_minor, 1, MAX_MINOR, true)!,
  until: day("until", body?.until, MAX_DAYS),
  note: text("note", body?.note, 1000),
});

/** Also what an approval request for agreeing to an offer carries. */
export const acceptance = (body: Body): Acceptance => ({
  move: uuid("move", body?.move),
  holdDays: int("hold_days", body?.hold_days, 0, MAX_DAYS) ?? 7,
  skipWaitlist: body?.skip_waitlist === true,
});

/** S-SAL-01 (bible: POST /v1/offers, /v1/offers/{id}/{accept,counter,decline}). */
@Controller("v1/offers")
@UseGuards(AuthGuard)
export class OffersController {
  constructor(private readonly offers: OffersService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("closed") closed: unknown, @Query("artwork_id") artworkId: unknown) {
    return this.offers.list(actor, { closed: Boolean(closed), artworkId: artworkId ? uuid("artwork_id", artworkId) : null });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.offers.get(actor, uuid("id", id));
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.offers.create(actor, {
      ...named(body),
      artworkId: uuid("artwork_id", body?.artwork_id),
      contactId: uuid("contact_id", body?.contact_id),
      copy: body?.copy ? parseCopy("copy", body.copy) : null,
    });
  }

  @Post(":id/counter")
  @HttpCode(200)
  counter(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.offers.counter(actor, uuid("id", id), uuid("move", body?.move), named(body));
  }

  @Post(":id/accept")
  @HttpCode(200)
  accept(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.offers.accept(actor, uuid("id", id), acceptance(body));
  }

  @Post(":id/decline")
  @HttpCode(200)
  decline(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.offers.decline(actor, uuid("id", id), uuid("move", body?.move), oneOf("by", body?.by, SIDES), text("note", body?.note, 1000));
  }

  @Post(":id/invoice")
  invoice(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.offers.invoice(actor, uuid("id", id), oneOf("kind", body?.kind, KINDS));
  }
}
