import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { FOREIGN, STATES } from "../finance/tax.js";
import { validGstin, validPan } from "../settings/tax-ids.js";
import { parseCopy } from "./availability.js";
import { AGES, InvoiceMailService } from "./invoice-mail.service.js";
import { InvoicesService, KINDS, STATUSES, type InvoiceInput, type Instalment, type LineInput } from "./invoices.service.js";

type Body = Record<string, unknown> | undefined;
const MAX_MINOR = 1e12; // ₹1,000 crore a piece
const MAX_LINES = 100;
const MAX_INSTALMENTS = 12;

function line(value: unknown, i: number): LineInput {
  const l = (typeof value === "object" && value ? value : {}) as Record<string, unknown>;
  const at = `line ${i + 1}`;
  const hsn = text(`${at}: hsn`, l.hsn, 8);
  if (hsn && !/^[0-9]{4,8}$/.test(hsn)) invalid(`${at}: hsn must be 4 to 8 digits`);
  const qty = int(`${at}: qty`, l.qty, 1, 1000, true)!;
  const unit = int(`${at}: unit_minor`, l.unit_minor, 0, MAX_MINOR, true)!;
  const discount = int(`${at}: discount_minor`, l.discount_minor, 0, MAX_MINOR * 1000) ?? 0;
  if (discount > qty * unit) invalid(`${at}: the discount is more than the price`);
  return { id: l.id ? uuid(`${at}: id`, l.id) : null, description: text(`${at}: description`, l.description, 500, true)!, hsn, qty, unit_minor: unit, discount_minor: discount, purchase_minor: l.purchase_minor === undefined ? undefined : int(`${at}: purchase_minor`, l.purchase_minor, 0, MAX_MINOR) };
}

function schedule(value: unknown): Instalment[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_INSTALMENTS) invalid(`schedule must be a list of up to ${MAX_INSTALMENTS}`);
  const found = value.map((v: unknown, i) => {
    const s = (typeof v === "object" && v ? v : {}) as Record<string, unknown>;
    const at = `instalment ${i + 1}`;
    return { label: text(`${at}: label`, s.label, 60, true)!, due_on: calendarDay(`${at}: due_on`, s.due_on), amount_minor: int(`${at}: amount_minor`, s.amount_minor, 1, MAX_MINOR * 1000, true)! };
  });
  return found.sort((a, b) => a.due_on.localeCompare(b.due_on));
}

function invoice(body: Body): InvoiceInput {
  const gstin = text("buyer_gstin", body?.buyer_gstin, 15)?.toUpperCase() ?? null;
  if (gstin && !validGstin(gstin)) invalid("buyer_gstin is not a valid GSTIN");
  const supply = oneOf("supply_type", body?.supply_type, ["domestic", "export"] as const, "domestic");
  const place = text("place_of_supply", body?.place_of_supply, 2);
  if (supply === "domestic" && place && !(place in STATES)) invalid("place_of_supply must be a state code");
  if (!Array.isArray(body?.lines) || body.lines.length > MAX_LINES) invalid(`lines must be a list of up to ${MAX_LINES}`);
  return {
    location_id: uuid("location_id", body?.location_id),
    supply_type: supply,
    buyer_name: text("buyer_name", body?.buyer_name, 200, true)!,
    buyer_address: text("buyer_address", body?.buyer_address, 500),
    buyer_gstin: supply === "export" ? null : gstin,
    place_of_supply: supply === "export" ? FOREIGN : place,
    due_on: body?.due_on ? calendarDay("due_on", body.due_on) : null,
    terms: text("terms", body?.terms, 2000),
    schedule: schedule(body!.schedule),
    lines: (body!.lines as unknown[]).map(line),
  };
}

/** S-SAL-02/03 (bible: /v1/invoices). */
@Controller("v1/invoices")
@UseGuards(AuthGuard)
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly mail: InvoiceMailService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("kind") kind: unknown, @Query("status") status: unknown, @Query("overdue") overdue: unknown, @Query("before") before: unknown, @Query("artwork_id") artwork: unknown, @Query("age") age: unknown, @Query("q") q: unknown) {
    const from = age ? AGES.indexOf(int("age", age, 0, 91) as (typeof AGES)[number]) : overdue ? 1 : -1;
    if (age && from < 0) invalid(`age must be one of ${AGES.join(", ")}`);
    return this.invoices.list(actor, {
      kind: kind ? oneOf("kind", kind, [...KINDS, "credit_note"] as const) : null,
      status: status ? oneOf("status", status, STATUSES) : null,
      overdue: from < 0 ? null : [AGES[from]!, age ? (AGES[from + 1] ?? 1e6) - 1 : 1e6],
      before: before ? uuid("before", before) : null,
      artwork: artwork ? uuid("artwork_id", artwork) : null,
      q: text("q", q, 100),
    });
  }

  @Get("summary")
  @Header("Cache-Control", "no-store")
  summary(@CurrentActor() actor: Actor) {
    return this.mail.summary(actor);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.invoices.create(actor, {
      kind: oneOf("kind", body?.kind, KINDS),
      contactId: uuid("contact_id", body?.contact_id),
      artworkId: body?.artwork_id ? uuid("artwork_id", body.artwork_id) : null,
      copy: body?.copy ? parseCopy("copy", body.copy) : null,
      locationId: body?.location_id ? uuid("location_id", body.location_id) : null,
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.invoices.get(actor, uuid("id", id));
  }

  @Put(":id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.invoices.update(actor, uuid("id", id), int("version", body?.version, 1, 2 ** 31 - 1, true)!, invoice(body));
  }

  @Delete(":id")
  remove(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.invoices.remove(actor, uuid("id", id));
  }

  @Post(":id/works")
  @HttpCode(200)
  addWork(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.invoices.addWork(actor, uuid("id", id), text("inventory_no", body?.inventory_no, 40, true)!, body?.copy ? parseCopy("copy", body.copy) : null);
  }

  @Put(":id/buyer-tax-id")
  buyerTaxId(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    const pan = text("pan", body?.pan, 10)?.toUpperCase() ?? null;
    if (pan && !validPan(pan)) invalid("pan must be 5 letters, 4 digits and a letter");
    if (!pan && body?.declaration !== true) invalid("Send pan, or declaration: true");
    return this.invoices.setBuyerTaxId(actor, uuid("id", id), pan);
  }

  @Post(":id/duplicate")
  duplicate(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.invoices.duplicate(actor, uuid("id", id), oneOf("kind", body?.kind, KINDS));
  }

  @Post(":id/issue")
  @HttpCode(200)
  issue(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.invoices.issue(actor, uuid("id", id), int("total_minor", body?.total_minor, 0, Number.MAX_SAFE_INTEGER, true)!);
  }

  @Post(":id/send")
  @HttpCode(200)
  send(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.mail.send(actor, uuid("id", id), oneOf("kind", body?.kind, ["copy", "reminder"] as const));
  }

  @Put(":id/reminders")
  reminders(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    if (typeof body?.on !== "boolean") invalid("on must be true or false");
    return this.mail.setReminders(actor, uuid("id", id), body!.on as boolean);
  }

  @Post(":id/credit-note")
  credit(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.invoices.credit(actor, uuid("id", id), text("reason", body?.reason, 500, true)!);
  }
}

/** For the buyer who was emailed an invoice; they have no account. */
@Controller("v1/public/invoices")
export class SharedInvoicesController {
  constructor(private readonly mail: InvoiceMailService) {}

  @Get(":id/:seal")
  @Header("Cache-Control", "no-store")
  open(@Param("id") id: string, @Param("seal") seal: string) {
    return this.mail.open(uuid("id", id), seal);
  }
}
