import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { int, text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { MAX_MINOR } from "../sales/payments.controller.js";
import { ConnectionsService } from "./connections.service.js";
import { PaymentLinksService } from "./payment-links.service.js";

type Body = Record<string, unknown> | undefined;

/** S-SET-04 (bible: /v1/integrations). */
@Controller("v1/integrations")
@UseGuards(AuthGuard)
export class IntegrationsController {
  constructor(
    private readonly connections: ConnectionsService,
    private readonly links: PaymentLinksService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor) {
    return this.connections.list(actor);
  }

  @Post("razorpay")
  connect(@CurrentActor() actor: Actor, @Body() body: Body) {
    const [keyId, secret] = [body?.key_id, body?.key_secret];
    if (typeof keyId !== "string" || !/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/.test(keyId)) invalid("The key id starts with rzp_live_ or rzp_test_");
    if (typeof secret !== "string" || !/^[\x21-\x7e]{10,100}$/.test(secret)) invalid("The key secret is not complete");
    return this.connections.connect(actor, { keyId, secret });
  }

  @Post("razorpay/webhook-secret")
  @Header("Cache-Control", "no-store")
  secret(@CurrentActor() actor: Actor) {
    return this.connections.webhookSecret(actor);
  }

  @Post("razorpay/check")
  @HttpCode(200)
  check(@CurrentActor() actor: Actor) {
    return this.links.checkNow(actor);
  }

  @Post("razorpay/disconnect")
  @HttpCode(200)
  disconnect(@CurrentActor() actor: Actor) {
    return this.links.disconnect(actor);
  }
}

/** S-SAL-04: links that buyers pay by, and money Razorpay reports that nothing here explains. */
@Controller("v1/payment-links")
@UseGuards(AuthGuard)
export class PaymentLinksController {
  constructor(private readonly links: PaymentLinksService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  forInvoice(@CurrentActor() actor: Actor, @Query("invoice_id") invoiceId: unknown) {
    return this.links.forInvoice(actor, uuid("invoice_id", invoiceId));
  }

  @Get("unmatched")
  @Header("Cache-Control", "no-store")
  unmatched(@CurrentActor() actor: Actor) {
    return this.links.unmatched(actor);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.links.create(actor, {
      invoice_id: uuid("invoice_id", body?.invoice_id),
      amount_minor: int("amount_minor", body?.amount_minor, 100, MAX_MINOR, true)!, // Razorpay takes one rupee or more
      days: int("days", body?.days, 1, 180, true)!,
      email_buyer: body?.email_buyer === true,
    });
  }

  @Post(":id/check")
  @HttpCode(200)
  check(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.links.check(actor, uuid("id", id));
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.links.cancel(actor, uuid("id", id));
  }

  @Post("unmatched/:id/resolve")
  @HttpCode(200)
  resolve(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.links.resolve(actor, uuid("id", id), text("note", body?.note, 500, true)!);
  }
}

/** Razorpay calls this. No sign-in: the signature over the raw body (main.ts keeps it) is what proves it. */
@Controller("v1/webhooks/razorpay")
export class RazorpayWebhookController {
  constructor(private readonly links: PaymentLinksService) {}

  @Post(":id")
  @HttpCode(200)
  receive(@Param("id") id: string, @Req() req: Request, @Headers("x-razorpay-signature") signature = "", @Headers("x-razorpay-event-id") eventId?: string) {
    if (!Buffer.isBuffer(req.body)) invalid("The message is empty");
    return this.links.receive(uuid("id", id), req.body, signature, eventId?.slice(0, 200) ?? null);
  }
}
