import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { int, oneOf, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { acceptance } from "../sales/offers.controller.js";
import { MAX_MINOR, moneyInput } from "../sales/payments.controller.js";
import { ACTION_NAMES, type Action } from "./actions.js";
import { ApprovalsService } from "./approvals.service.js";

type Body = Record<string, unknown> | undefined;

function payload(action: Action, body: Body): Record<string, unknown> {
  if (action === "refund") return { ...moneyInput(body) };
  if (action === "discount") return { total_minor: int("total_minor", body?.total_minor, 0, Number.MAX_SAFE_INTEGER, true) };
  if (action === "price") return { retail_price_minor: int("retail_price_minor", body?.retail_price_minor, 0, MAX_MINOR, true) };
  if (action === "offer") return { ...acceptance(body) };
  return {};
}

/** S-DSH-05 (bible: /v1/approvals request, decide). */
@Controller("v1/approvals")
@UseGuards(AuthGuard)
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("closed") closed: unknown) {
    return this.approvals.list(actor, !closed);
  }

  @Post()
  request(@CurrentActor() actor: Actor, @Body() body: Body) {
    const action = oneOf("action", body?.action, ACTION_NAMES);
    return this.approvals.request(actor, {
      action,
      entityId: uuid("entity_id", body?.entity_id),
      payload: payload(action, body),
      reason: text("reason", body?.reason, 500, true)!,
    });
  }

  @Post(":id/approve")
  @HttpCode(200)
  approve(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.approvals.decide(actor, uuid("id", id), true, text("note", body?.note, 500));
  }

  @Post(":id/reject")
  @HttpCode(200)
  reject(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.approvals.decide(actor, uuid("id", id), false, text("note", body?.note, 500, true));
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.approvals.cancel(actor, uuid("id", id));
  }
}
