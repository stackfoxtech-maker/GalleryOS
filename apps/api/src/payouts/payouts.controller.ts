import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { int, oneOf, pastDay, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { MAX_MINOR } from "../sales/payments.controller.js";
import { validPan } from "../settings/tax-ids.js";
import { PAY_METHODS, PayoutsService, type BankDetails, type NewPayout } from "./payouts.service.js";

type Body = Record<string, unknown> | undefined;

function adjustments(value: unknown): NewPayout["adjustments"] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 20) invalid("adjustments must be a list of up to 20");
  return value.map((v: unknown, i) => {
    const a = (typeof v === "object" && v ? v : {}) as Record<string, unknown>;
    const amount = int(`adjustment ${i + 1}: amount_minor`, a.amount_minor, -MAX_MINOR, MAX_MINOR, true)!;
    if (amount === 0) invalid(`adjustment ${i + 1}: the amount is zero`);
    return { description: text(`adjustment ${i + 1}: description`, a.description, 200, true)!, amount_minor: amount };
  });
}

function bank(body: Body): BankDetails {
  const number = text("number", body?.number, 30, true)!.replace(/[\s-]/g, "");
  if (!/^\d{9,18}$/.test(number)) invalid("An Indian account number has 9 to 18 digits");
  const ifsc = text("ifsc", body?.ifsc, 20, true)!.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) invalid("An IFSC has 11 characters, like HDFC0001234");
  const pan = text("pan", body?.pan, 20)?.toUpperCase() ?? null;
  if (pan && !validPan(pan)) invalid("That is not a valid PAN");
  return { holder_name: text("holder_name", body?.holder_name, 200, true)!, number, ifsc, pan, reason: text("reason", body?.reason, 500, true)! };
}

/** S-FIN-01 (bible: /v1/payouts preview, approve, release, statement). Approving is /v1/approvals. */
@Controller("v1/payouts")
@UseGuards(AuthGuard)
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor) {
    return this.payouts.list(actor);
  }

  @Get("payees/:id")
  @Header("Cache-Control", "no-store")
  payee(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.payouts.payee(actor, uuid("id", id));
  }

  @Post("payees/:id/bank-details")
  proposeAccount(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.payouts.proposeAccount(actor, uuid("id", id), bank(body));
  }

  /** An empty reason ends the hold. */
  @Put("sales/:id/hold")
  hold(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.payouts.hold(actor, uuid("id", id), text("reason", body?.reason, 500));
  }

  @Post()
  prepare(@CurrentActor() actor: Actor, @Body() body: Body) {
    const bps = int("tds_bps", body?.tds_bps, 0, 10_000) ?? 0;
    return this.payouts.prepare(actor, {
      payee_id: uuid("payee_id", body?.payee_id),
      due_minor: int("due_minor", body?.due_minor, -MAX_MINOR, MAX_MINOR, true)!,
      adjustments: adjustments(body?.adjustments),
      tds_bps: bps,
      tds_section: bps ? text("tds_section", body?.tds_section, 50, true) : null,
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.payouts.get(actor, uuid("id", id));
  }

  @Post(":id/ask")
  @HttpCode(200)
  ask(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.payouts.askAgain(actor, uuid("id", id));
  }

  @Post(":id/paid")
  @HttpCode(200)
  paid(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.payouts.paid(actor, uuid("id", id), { method: oneOf("method", body?.method, PAY_METHODS), day: pastDay("day", body?.day), reference: text("reference", body?.reference, 100, true)! });
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.payouts.cancel(actor, uuid("id", id), text("reason", body?.reason, 500, true)!);
  }
}
