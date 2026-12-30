import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { MembersService, type MemberChange, type NewInvitation } from "./members.service.js";

type Body = Record<string, unknown> | undefined;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLE = /^[A-Z]{2,4}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function role(value: unknown): string {
  if (typeof value !== "string" || !ROLE.test(value)) invalid("role must be a role code such as DIR");
  return value;
}

function invitation(body: Body): NewInvitation {
  const email = text("email", body?.email, 254, true)!.toLowerCase();
  if (!EMAIL.test(email)) invalid("email is not an email address");
  const accessUntil = text("access_until", body?.access_until, 10);
  if (accessUntil && !(DATE.test(accessUntil) && new Date(`${accessUntil}T23:59:59+05:30`) > new Date())) {
    invalid("access_until must be today or a later date, as YYYY-MM-DD");
  }
  const location = body?.location_id;
  return {
    email,
    role: role(body?.role),
    locationId: location === undefined || location === null || location === "" ? null : uuid("location_id", location),
    accessUntil,
  };
}

/** S-SET-02 (bible: /v1/members; /v1/roles). */
@Controller("v1")
@UseGuards(AuthGuard)
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get("roles")
  roles(@CurrentActor() actor: Actor) {
    return this.members.roles(actor);
  }

  @Get("members")
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor) {
    return this.members.list(actor);
  }

  @Patch("members/:id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    const change: MemberChange = {};
    if (body?.role !== undefined) change.role = role(body.role);
    if (body?.status !== undefined) {
      if (body.status !== "active" && body.status !== "suspended" && body.status !== "ended") {
        invalid("status must be active, suspended or ended");
      }
      change.status = body.status;
    }
    if (!change.role && !change.status) invalid("send role or status");
    return this.members.update(actor, uuid("id", id), change);
  }

  @Post("invitations")
  invite(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.members.invite(actor, invitation(body));
  }

  @Post("invitations/:id/resend")
  @HttpCode(200)
  resend(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.members.resend(actor, uuid("id", id));
  }

  @Post("invitations/:id/revoke")
  @HttpCode(200)
  revoke(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.members.revoke(actor, uuid("id", id));
  }
}

/** The invitee's side: open invitations are listed in /v1/me/context. */
@Controller("v1/me/invitations")
@UseGuards(UserGuard)
export class MyInvitationsController {
  constructor(private readonly members: MembersService) {}

  @Post(":id/accept")
  @HttpCode(200)
  accept(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.members.accept(actor.userId!, uuid("id", id));
  }
}
