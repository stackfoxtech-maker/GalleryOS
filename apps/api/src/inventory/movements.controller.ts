import { Body, Controller, Get, Param, Post, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { oneOf, pastDay, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { parseCopy } from "../sales/availability.js";
import { MOVES, MovementsService } from "./movements.service.js";

type Body = Record<string, unknown> | undefined;

/** INV-004: where a work's copies are (bible §17.2). */
@Controller("v1/artworks/:id/movements")
@UseGuards(AuthGuard)
export class MovementsController {
  constructor(private readonly movements: MovementsService) {}

  @Get()
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.movements.get(actor, uuid("id", id));
  }

  @Post()
  move(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.movements.move(
      actor, uuid("id", id), parseCopy("copy", body?.copy ?? "1"), uuid("to_location_id", body?.to_location_id), oneOf("reason", body?.reason, MOVES), pastDay("day", body?.day), text("note", body?.note, 500),
    );
  }

  @Post("delivery")
  deliver(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.movements.deliver(actor, uuid("id", id), parseCopy("copy", body?.copy ?? "1"), text("name", body?.name, 200, true)!, pastDay("day", body?.day), text("note", body?.note, 500));
  }
}
