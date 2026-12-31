import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { calendarDay, email, int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor, StaffRole } from "../db/db.service.js";
import { FLAGS, type Flag } from "./flags.js";
import { LIMITS, SystemService, TOPICS, type Proposal } from "./system.service.js";

type Json = Record<string, unknown> | undefined;
const ROLES: StaffRole[] = ["PSA", "VER", "TNS", "SUP", "PCUR", "PFIN"];

function proposal(body: Json): Proposal {
  const kind = oneOf("kind", body?.kind, ["legal_limit", "tax_rate", "art_treasure"] as const);
  const rest = { effective_from: calendarDay("effective_from", body?.effective_from), source: text("source", body?.source, 300, true)! };
  if (rest.source.length < 3) invalid("source must say where this is written");
  if (kind === "legal_limit") return { kind, key: oneOf("key", body?.key, LIMITS), name: null, value: int("value", body?.value, 1, 1e15, true)!, ...rest };
  if (kind === "art_treasure") {
    const key = text("key", body?.key, 200, true)!;
    if (!/[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(key)) invalid("key must be an artist's name");
    return { kind, key, name: null, value: int("value", body?.value, 0, 1, true)!, ...rest };
  }
  const key = text("key", body?.key, 8, true)!;
  if (!/^\d{4,8}$/.test(key)) invalid("key must be an HSN of 4 to 8 digits");
  const name = text("name", body?.name, 200, true)!;
  if (name.length < 2) invalid("name must say what the HSN is for");
  return { kind, key, name, value: int("value", body?.value, 0, 10_000, true)!, ...rest };
}

/** S-ADM-10 (bible: /v1/admin/system). */
@Controller("v1/admin/system")
@UseGuards(UserGuard)
export class SystemController {
  constructor(private readonly system: SystemService) {}

  @Get("flags")
  flags(@CurrentActor() actor: Actor) {
    return this.system.flags(actor);
  }

  @Post("flags")
  @HttpCode(200)
  setFlag(@CurrentActor() actor: Actor, @Body() body: Json) {
    const tenantId = body?.tenant_id ? uuid("tenant_id", body.tenant_id) : null;
    const flag = oneOf("flag", body?.flag, Object.keys(FLAGS) as Flag[]);
    if (tenantId && flag === "new_galleries") invalid("This one is for everyone only");
    return this.system.setFlag(actor, { flag, tenantId, value: oneOf("value", body?.value, tenantId ? ["on", "off", "default"] : ["on", "off", "stopped"]), note: text("note", body?.note, 500, true)! });
  }

  @Get("reference")
  reference(@CurrentActor() actor: Actor) {
    return this.system.reference(actor);
  }

  @Post("reference")
  propose(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.system.propose(actor, proposal(body));
  }

  @Post("reference/:id/approve")
  @HttpCode(200)
  approve(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.system.decide(actor, uuid("id", id), true);
  }

  @Post("reference/:id/reject")
  @HttpCode(200)
  reject(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.system.decide(actor, uuid("id", id), false);
  }

  @Get("audit")
  log(@CurrentActor() actor: Actor, @Query() q: Record<string, unknown>) {
    return this.system.log(
      actor,
      {
        topic: q.topic ? oneOf("topic", q.topic, TOPICS) : null,
        person: q.person ? uuid("person", q.person) : null,
        gallery: text("gallery", q.gallery, 100),
        from: q.from ? calendarDay("from", q.from) : null,
        to: q.to ? calendarDay("to", q.to) : null,
      },
      q.before ? uuid("before", q.before) : null,
    );
  }

  @Get("staff")
  people(@CurrentActor() actor: Actor) {
    return this.system.people(actor);
  }

  @Post("staff")
  addRole(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.system.addRole(actor, email("email", body?.email, true)!, oneOf("role", body?.role, ROLES));
  }

  @Post("second-factor/reset")
  @HttpCode(200)
  resetSecondFactor(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.system.resetSecondFactor(actor, email("email", body?.email, true)!, text("reason", body?.reason, 500, true)!);
  }

  @Post("staff/:id/end")
  @HttpCode(200)
  endRole(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.system.endRole(actor, uuid("id", id), oneOf("role", body?.role, ROLES));
  }
}
