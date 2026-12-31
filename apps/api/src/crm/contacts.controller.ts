import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { day, email, int, list, oneOf, phone, several, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { ACTIVITY_KINDS, ContactsService, NEWS, TOLD, TYPES, type ContactInput } from "./contacts.service.js";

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
  list(@CurrentActor() actor: Actor, @Query() q: Record<string, unknown>) {
    return this.contacts.list(actor, {
      q: text("q", q.q, 100),
      type: q.type ? oneOf("type", q.type, TYPES) : null,
      tag: text("tag", q.tag, 50),
      interest: text("interest", q.interest, 50),
      budget: text("budget", q.budget, 50),
      advisor: !q.advisor || q.advisor === "none" ? (q.advisor ? "none" : null) : uuid("advisor", q.advisor),
      quiet: int("quiet", q.quiet, 1, 3650),
      news: q.news ? oneOf("news", q.news, ["email", "whatsapp", "none"] as const) : null,
      due: q.due === "1",
      ids: q.ids ? several(String(q.ids).split(",")) : null,
      page: int("page", q.page, 1, 10_000) ?? 1,
    });
  }

  @Get("words")
  words(@CurrentActor() actor: Actor) {
    return this.contacts.words(actor);
  }

  /** Up to a page of the list at a time. An empty advisor_id means nobody; without the field, advisors stay. */
  @Post("bulk")
  @HttpCode(200)
  bulk(@CurrentActor() actor: Actor, @Body() body: Body) {
    const change = {
      ...(body?.advisor_id !== undefined && { advisor_id: body.advisor_id ? uuid("advisor_id", body.advisor_id) : null }),
      add_tags: list("add_tags", body?.add_tags),
      remove_tags: list("remove_tags", body?.remove_tags),
    };
    if (!("advisor_id" in change) && !change.add_tags.length && !change.remove_tags.length) invalid("Choose something to change");
    return this.contacts.bulk(actor, several(body?.ids), change);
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

  @Post(":id/consents")
  consent(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    if (typeof body?.agreed !== "boolean") invalid("agreed must be true or false");
    return this.contacts.noteConsent(actor, uuid("id", id), oneOf("purpose", body!.purpose, NEWS), body!.agreed as boolean, oneOf("how", body!.how, TOLD));
  }

  @Post(":id/merge")
  @HttpCode(200)
  merge(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.contacts.merge(actor, uuid("id", id), uuid("from", body?.from), contact(body));
  }
}
