import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { int, oneOf, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { parseCopy } from "../sales/availability.js";
import { CURRENCIES, KINDS, PRICES, type Kind } from "./document.js";
import { LABELS, LabelsService } from "./labels.service.js";
import { PublicationsService, type QuickInput } from "./publications.service.js";

type Body = Record<string, unknown> | undefined;
const MAX_WORKS = 100;

/** The works, or all those of a show. */
function chosen(body: Body) {
  const given = body?.works ?? [];
  if (!Array.isArray(given) || given.length > MAX_WORKS) invalid(`works must be a list of up to ${MAX_WORKS}`);
  return { show_id: body?.show_id ? uuid("show_id", body.show_id) : null, works: [...new Set(given.map((id: unknown, i: number) => uuid(`work ${i + 1}`, id)))] };
}

function quick(body: Body): QuickInput {
  const kind = oneOf("kind", body?.kind, Object.keys(KINDS) as Kind[]);
  const { show_id: showId, works } = chosen(body);
  const copy = body?.copy ? parseCopy("copy", body.copy) : null;
  if (copy && (works.length !== 1 || showId)) invalid("copy is for one work at a time");
  const prices = kind === "certificate" ? "none" : oneOf("prices", body?.prices, PRICES, "none");
  const currency = body?.currency && prices !== "none" ? oneOf("currency", body.currency, CURRENCIES) : null;
  const rate = currency ? Number(body?.rate) : null;
  if (rate !== null && !(rate >= 0.0001 && rate <= 1_000_000)) invalid(`rate must say how much one ${currency} costs`);
  return {
    kind,
    title: text("title", body?.title, 200),
    works,
    show_id: showId,
    copy,
    prices,
    trade_bps: prices === "trade" ? int("trade_bps", body?.trade_bps, 1, 9_000, true)! : 0,
    currency,
    rate,
    about: body?.about === true,
    contact_id: body?.contact_id ? uuid("contact_id", body.contact_id) : null,
    mark: body?.mark === true,
  };
}

/** S-CAT-04 (bible: POST /v1/publications/quick). */
@Controller("v1/publications")
@UseGuards(AuthGuard)
export class PublicationsController {
  constructor(private readonly publications: PublicationsService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.publications.list(actor);
  }

  @Post("quick/preview")
  @HttpCode(200)
  preview(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.publications.preview(actor, quick(body));
  }

  @Post("quick")
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.publications.create(actor, quick(body), text("sha256", body?.sha256, 64, true)!, body?.send === true);
  }

  @Get(":id")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.publications.get(actor, uuid("id", id));
  }

  @Post(":id/withdraw")
  @HttpCode(200)
  withdraw(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.publications.withdraw(actor, uuid("id", id));
  }
}

/** S-INV-08 (bible: /v1/labels). */
@Controller("v1/labels")
@UseGuards(AuthGuard)
export class LabelsController {
  constructor(private readonly labels: LabelsService) {}

  @Post()
  @HttpCode(200)
  make(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.labels.make(actor, { ...chosen(body), kind: oneOf("kind", body?.kind, LABELS), price: body?.price === true, language: oneOf("language", body?.language, ["en", "hi"] as const, "en") });
  }
}

/** For the person who was sent a link; they have no account. */
@Controller("v1/public/documents")
export class SharedDocumentsController {
  constructor(private readonly publications: PublicationsService) {}

  @Get(":id/:seal")
  @Header("Cache-Control", "no-store")
  open(@Param("id") id: string, @Param("seal") seal: string) {
    return this.publications.open(uuid("id", id), seal);
  }
}
