import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { calendarDay, email, int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { ConsignmentsService, TABS, type AgreementInput } from "./consignments.service.js";

type Body = Record<string, unknown> | undefined;
const MAX_WORKS = 500;
const share = (field: string, value: unknown, required = false) => int(field, value, 0, 10_000, required);

function items(field: string, value: unknown, max: number): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > max) invalid(`${field} must be a list of up to ${max}`);
  return value.map((v: unknown) => (typeof v === "object" && v ? v : {}) as Record<string, unknown>);
}

function agreement(body: Body): AgreementInput {
  const terms = (typeof body?.terms === "object" && body.terms ? body.terms : {}) as Record<string, unknown>;
  const works = items("works", body?.works, MAX_WORKS).map((w, i) => ({
    artwork_id: uuid(`work ${i + 1}: artwork_id`, w.artwork_id),
    agreed_price_minor: int(`work ${i + 1}: agreed_price_minor`, w.agreed_price_minor, 0, 1e12),
    artist_share_bps: share(`work ${i + 1}: artist_share_bps`, w.artist_share_bps),
  }));
  if (new Set(works.map((w) => w.artwork_id)).size !== works.length) invalid("A work is on the list twice");
  return {
    party_name: text("party_name", body?.party_name, 200, true)!,
    party_email: email("party_email", body?.party_email),
    party_address: text("party_address", body?.party_address, 500),
    starts_on: calendarDay("starts_on", body?.starts_on),
    ends_on: body?.ends_on ? calendarDay("ends_on", body.ends_on) : null,
    artist_share_bps: share("artist_share_bps", body?.artist_share_bps, true)!,
    terms: {
      discount: oneOf("discount", terms.discount, ["shared", "gallery"] as const),
      return_days: int("return_days", terms.return_days, 0, 90, true)!,
      pay_days: int("pay_days", terms.pay_days, 0, 180, true)!,
      clauses: items("clauses", terms.clauses, 30).map((c, i) => ({ title: text(`clause ${i + 1}: title`, c.title, 100, true)!, text: text(`clause ${i + 1}: text`, c.text, 4000, true)! })),
    },
    works,
    add: text("add", body?.add, 40),
  };
}

/** S-CSG-01, S-CSG-02 (bible: /v1/consignments). */
@Controller("v1/consignments")
@UseGuards(AuthGuard)
export class ConsignmentsController {
  constructor(private readonly consignments: ConsignmentsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query("tab") tab: unknown) {
    return this.consignments.list(actor, oneOf("tab", tab, TABS, "active"));
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.consignments.create(actor, body?.artist_id ? { artist_id: uuid("artist_id", body.artist_id) } : { contact_id: uuid("contact_id", body?.contact_id) });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.consignments.get(actor, uuid("id", id));
  }

  @Put(":id")
  update(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.consignments.update(actor, uuid("id", id), agreement(body));
  }

  @Post(":id/send")
  @HttpCode(200)
  send(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.consignments.send(actor, uuid("id", id));
  }

  @Post(":id/signed-on-paper")
  @HttpCode(200)
  signedOnPaper(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    const day = calendarDay("day", body?.day);
    if (day > new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format()) invalid("day cannot be in the future");
    return this.consignments.signedOnPaper(actor, uuid("id", id), text("name", body?.name, 200, true)!, day);
  }

  @Post(":id/take-back")
  @HttpCode(200)
  takeBack(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.consignments.takeBack(actor, uuid("id", id));
  }

  @Post(":id/discard")
  @HttpCode(200)
  discard(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.consignments.discard(actor, uuid("id", id));
  }

  @Post(":id/addendum")
  addendum(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.consignments.amend(actor, uuid("id", id), false);
  }

  @Post(":id/renewal")
  renewal(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.consignments.amend(actor, uuid("id", id), true);
  }

  @Post(":id/end")
  @HttpCode(200)
  end(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.consignments.end(actor, uuid("id", id), text("reason", body?.reason, 500, true)!);
  }
}

/** For the artist or owner, who has no account: the emailed link is the key. */
@Controller("v1/sign/:id/:seal")
export class SigningController {
  constructor(private readonly consignments: ConsignmentsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  open(@Param("id") id: string, @Param("seal") seal: string) {
    return this.consignments.open(uuid("id", id), seal);
  }

  @Post("sign")
  @HttpCode(200)
  sign(@Param("id") id: string, @Param("seal") seal: string, @Headers("user-agent") device: string | undefined, @Body() body: Body) {
    return this.consignments.sign(uuid("id", id), seal, text("name", body?.name, 200, true)!, text("sha256", body?.sha256, 64, true)!, device ?? "");
  }

  @Post("decline")
  @HttpCode(200)
  decline(@Param("id") id: string, @Param("seal") seal: string, @Body() body: Body) {
    return this.consignments.decline(uuid("id", id), seal, text("reason", body?.reason, 1000, true)!);
  }
}
