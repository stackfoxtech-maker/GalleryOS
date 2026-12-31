import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { day, email, list, oneOf, phone, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { ACTIVITY_KINDS, ContactsService, TYPES, type ContactInput } from "./contacts.service.js";

type Body = Record<string, unknown> | undefined;

export function contact(body: Body): ContactInput {
  const types = list("types", body?.types).map((t) => oneOf("types", t, TYPES));
  if (!types.length) invalid("types needs at least one of " + TYPES.join(", "));
  return {
    full_name: text("full_name", body?.full_name, 200, true)!,
    email: email("email", body?.email),
    phone: phone("phone", body?.phone),
    types,
    tags: list("tags", body?.tags),
    interests: list("interests", body?.interests),
    budget_band: text("budget_band", body?.budget_band, 50),
    advisor_id: body?.advisor_id ? uuid("advisor_id", body.advisor_id) : null,
  };
}

/** S-CRM-01 and S-CRM-02 (bible: /v1/contacts merge, timeline, consent). */
@Controller("v1/contacts")
@UseGuards(AuthGuard)
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query("q") q: unknown, @Query("type") type: unknown, @Query("due") due: unknown, @Query("before") before: unknown) {
    return this.contacts.list(actor, {
      q: text("q", q, 100),
      type: type ? oneOf("type", type, TYPES) : null,
      due: due === "1",
      before: before ? uuid("before", before) : null,
    });
  }

  @Get("advisors")
  advisors(@CurrentActor() actor: Actor) {
    return this.contacts.advisors(actor);
  }

  @Get(":id")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.contacts.get(actor, uuid("id", id));
  }

  @Get(":id/timeline")
  timeline(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.contacts.timeline(actor, uuid("id", id));
  }

  @Get(":id/works")
  works(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.contacts.works(actor, uuid("id", id));
  }

  @Put(":id/follow-up")
  followUp(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.contacts.followUp(actor, uuid("id", id), body?.on ? day("on", body.on, 730) : null, text("note", body?.note, 500));
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.contacts.create(actor, contact(body));
  }

  @Put(":id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.contacts.update(actor, uuid("id", id), contact(body));
  }

  @Post(":id/activities")
  log(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.contacts.log(actor, uuid("id", id), oneOf("kind", body?.kind, ACTIVITY_KINDS), text("body", body?.body, 5000, true)!);
  }

  @Post(":id/merge")
  @HttpCode(200)
  merge(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.contacts.merge(actor, uuid("id", id), uuid("from", body?.from), contact(body));
  }
}
