import { Body, Controller, Get, Header, Param, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { today } from "../finance/tax.js";
import { METHODS, PaymentsService, type Money } from "./payments.service.js";

type Body = Record<string, unknown> | undefined;
export const MAX_MINOR = 1e12;

export function moneyInput(body: Body): Money {
  const day = calendarDay("day", body?.day);
  if (day > today()) invalid("day must be today or earlier");
  return {
    key: uuid("key", body?.key),
    amount: int("amount_minor", body?.amount_minor, 1, MAX_MINOR, true)!,
    method: oneOf("method", body?.method, METHODS),
    day,
    reference: text("reference", body?.reference, 100),
  };
}

/** S-SAL-04 (bible: /v1/payments record-offline, refund). */
@Controller("v1/payments")
@UseGuards(AuthGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("before") before: unknown) {
    return this.payments.list(actor, before ? uuid("before", before) : null);
  }

  @Get("due")
  @Header("Cache-Control", "no-store")
  due(@CurrentActor() actor: Actor, @Query("invoice_id") invoiceId: unknown) {
    return this.payments.due(actor, invoiceId ? uuid("invoice_id", invoiceId) : null);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.payments.get(actor, uuid("id", id));
  }

  @Post()
  record(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.payments.record(actor, uuid("invoice_id", body?.invoice_id), moneyInput(body), text("note", body?.note, 500));
  }

  @Post(":id/refunds")
  refund(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.payments.refund(actor, uuid("id", id), moneyInput(body), text("reason", body?.reason, 500, true)!);
  }
}
