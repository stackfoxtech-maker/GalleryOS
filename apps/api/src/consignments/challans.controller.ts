import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, int, oneOf, pastDay, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { parseCopy } from "../sales/availability.js";
import { validGstin } from "../settings/tax-ids.js";
import { ChallansService, REASONS, TABS, type Direction, type NewChallan } from "./challans.service.js";

type Body = Record<string, unknown> | undefined;
const DIRECTIONS = Object.keys(REASONS) as Direction[];
const MAX_LINES = 500;

function items(field: string, value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0) invalid("Choose at least one work");
  if (value.length > MAX_LINES) invalid(`${field} must be a list of up to ${MAX_LINES}`);
  return value.map((v: unknown) => (typeof v === "object" && v ? v : {}) as Record<string, unknown>);
}

function eWayBill(value: unknown): string | null {
  const number = text("e_way_bill", value, 20)?.replace(/[\s-]/g, "") ?? null;
  if (number && !/^\d{12}$/.test(number)) invalid("The e-way bill number has 12 digits");
  return number;
}

/** Goods on approval must be invoiced within six months of leaving (CGST Act s.31(7)). */
function dueBack(value: unknown, issued: string, approval: boolean): string | null {
  const due = value ? calendarDay("due_back_on", value) : null;
  if (due && due < issued) invalid("The works are due back before they leave");
  if (approval) {
    const latest = new Date(`${issued}T00:00:00Z`);
    latest.setUTCMonth(latest.getUTCMonth() + 6);
    if (!due || due > latest.toISOString().slice(0, 10)) invalid("Works on approval need a day to come back, within six months: after that the law treats them as sold");
  }
  return due;
}

function challan(body: Body): NewChallan {
  const direction = oneOf("direction", body?.direction, DIRECTIONS);
  const reason = oneOf("reason", body?.reason, REASONS[direction]);
  const gstin = text("party_gstin", body?.party_gstin, 15)?.toUpperCase() ?? null;
  if (gstin && !validGstin(gstin)) invalid("party_gstin is not a valid GSTIN");
  const issued = pastDay("issued_on", body?.issued_on);
  return {
    direction,
    reason,
    consignment_id: body?.consignment_id ? uuid("consignment_id", body.consignment_id) : null,
    party_name: text("party_name", body?.party_name, 200, true)!,
    party_address: text("party_address", body?.party_address, 500, direction === "outward"),
    party_gstin: gstin,
    location_id: uuid("location_id", body?.location_id),
    issued_on: issued,
    due_back_on: dueBack(body?.due_back_on, issued, direction === "outward" && reason === "approval"),
    their_reference: text("their_reference", body?.their_reference, 50),
    e_way_bill: eWayBill(body?.e_way_bill),
    transport: text("transport", body?.transport, 200),
    note: text("note", body?.note, 1000),
    lines: items("lines", body?.lines).map((l, i) => ({
      artwork_id: uuid(`line ${i + 1}: artwork_id`, l.artwork_id),
      copy: parseCopy(`line ${i + 1}: copy`, l.copy ?? "1"),
      value_minor: int(`line ${i + 1}: value_minor`, l.value_minor, 0, 1e12),
      condition: text(`line ${i + 1}: condition`, l.condition, 500),
    })),
  };
}

/** S-CSG-03 (bible: /v1/challans). */
@Controller("v1/challans")
@UseGuards(AuthGuard)
export class ChallansController {
  constructor(private readonly challans: ChallansService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("tab") tab: unknown) {
    return this.challans.list(actor, oneOf("tab", tab, TABS, "out"));
  }

  /** Reads only; a POST because the list of works can be long. */
  @Post("prepare")
  @HttpCode(200)
  prepare(@CurrentActor() actor: Actor, @Body() body: Body) {
    const works = (text("works", body?.works, 20_000) ?? "").split(/[\n,;]+/).map((w) => w.trim()).filter(Boolean);
    if (works.length > MAX_LINES) invalid(`Up to ${MAX_LINES} works fit on one challan`);
    return this.challans.prepare(actor, {
      direction: oneOf("direction", body?.direction, DIRECTIONS),
      consignment_id: body?.consignment_id ? uuid("consignment_id", body.consignment_id) : null,
      works,
    });
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.challans.create(actor, challan(body));
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.challans.get(actor, uuid("id", id));
  }

  @Put(":id/transport")
  transport(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.challans.setTransport(actor, uuid("id", id), eWayBill(body?.e_way_bill), text("transport", body?.transport, 200));
  }

  @Post(":id/receive")
  @HttpCode(200)
  receive(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    const back = items("items", body?.items).map((i, n) => ({ edition_id: uuid(`item ${n + 1}: edition_id`, i.edition_id), condition: text(`item ${n + 1}: condition`, i.condition, 500) }));
    return this.challans.receive(actor, uuid("id", id), pastDay("day", body?.day), uuid("location_id", body?.location_id), back);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.challans.cancel(actor, uuid("id", id), text("reason", body?.reason, 500, true)!);
  }
}
