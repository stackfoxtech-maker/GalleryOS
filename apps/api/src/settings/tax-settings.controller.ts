import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, int, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { TaxSettingsService } from "./tax-settings.service.js";

type Body = Record<string, unknown> | undefined;

/** S-SET-03 (bible: /v1/settings/tax). */
@Controller("v1/settings/tax")
@UseGuards(AuthGuard)
export class TaxSettingsController {
  constructor(private readonly tax: TaxSettingsService) {}

  @Get()
  get(@CurrentActor() actor: Actor) {
    return this.tax.get(actor);
  }

  @Put()
  save(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.tax.save(actor, {
      gst_unregistered: body?.gst_unregistered === true,
      discount_limit_bps: int("discount_limit_bps", body?.discount_limit_bps, 0, 10_000, true)!,
      payment_terms_days: int("payment_terms_days", body?.payment_terms_days, 0, 365, true)!,
      payment_details: text("payment_details", body?.payment_details, 1000),
      lut_number: text("lut_number", body?.lut_number, 50),
      remind_buyers: body?.remind_buyers === true,
      margin_scheme: body?.margin_scheme === true,
    });
  }

  @Post("rates")
  addRate(@CurrentActor() actor: Actor, @Body() body: Body) {
    if (body?.confirmed !== true) invalid("Confirm the rate with your accountant first, then tick the box");
    const hsn = text("hsn", body?.hsn, 8, true)!;
    if (!/^[0-9]{4,8}$/.test(hsn)) invalid("hsn must be 4 to 8 digits");
    return this.tax.addRate(actor, {
      hsn,
      description: text("description", body?.description, 200, true)!,
      rate_bps: int("rate_bps", body?.rate_bps, 0, 10_000, true)!,
      effective_from: calendarDay("effective_from", body?.effective_from),
    });
  }

  @Delete("rates/:id")
  removeRate(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.tax.removeRate(actor, uuid("id", id));
  }
}
