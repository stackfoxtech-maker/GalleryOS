import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Put, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { oneOf, text, uuid } from "../common/input.js";
import { Problem, invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { MAIL_KINDS } from "../notifications/choices.js";
import { PrivacyService, SIGN_UP_NOTICE, type MailSettings } from "./privacy.service.js";

type Json = Record<string, unknown> | undefined;
const PURPOSES = ["email_marketing", "whatsapp_marketing"] as const;
/** As the select on the page (apps/web/app/(public)/me/privacy). */
const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles"] as const;

const time = (name: string, value: unknown) => (typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : invalid(`${name} must be a time, such as 21:00`));

function mailSettings(body: Json): MailSettings {
  const muted = body?.muted;
  if (!Array.isArray(muted)) invalid("muted must be a list");
  const [from, until] = body?.quiet_from ? [time("quiet_from", body.quiet_from), time("quiet_until", body.quiet_until)] : [null, null];
  if (from && from === until) invalid("Quiet hours must start and end at different times");
  return { muted: [...new Set((muted as unknown[]).map((m) => oneOf("muted", m, MAIL_KINDS)))], quiet_from: from, quiet_until: until, timezone: oneOf("timezone", body?.timezone, TIMEZONES), quiet_all: body?.quiet_all === true };
}

/** S-PUB-21: the last step of signing up, once the emailed code has shown whose account it is. */
@Controller("v1/me/sign-up")
@UseGuards(UserGuard)
export class SignUpController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  state(@CurrentActor() actor: Actor) {
    return this.privacy.signUpState(actor);
  }

  @Post()
  @HttpCode(200)
  finish(@CurrentActor() actor: Actor, @Body() body: Json) {
    if (typeof body?.adult !== "boolean") invalid("Say whether you are 18 or older");
    if (body?.notice_version !== SIGN_UP_NOTICE) throw new Problem(409, "notice_changed", "The wording has changed", "Load the page again and read it");
    return this.privacy.finishSignUp(actor, body.adult as boolean, body.feed_history === true);
  }
}

/** S-ACC-08 privacy centre. */
@Controller("v1/me")
@UseGuards(UserGuard)
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get("privacy")
  @Header("Cache-Control", "no-store")
  overview(@CurrentActor() actor: Actor) {
    return this.privacy.overview(actor);
  }

  @Get("consents")
  @Header("Cache-Control", "no-store")
  consents(@CurrentActor() actor: Actor) {
    return this.privacy.consents(actor);
  }

  @Put("galleries/:id/news")
  news(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.privacy.news(actor, uuid("id", id), oneOf("purpose", body?.purpose, PURPOSES), body?.on === true);
  }

  @Delete("galleries/:id")
  takeBack(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.privacy.takeBack(actor, uuid("id", id));
  }

  @Put("feed-history")
  feedHistory(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.privacy.feedHistory(actor, body?.on === true);
  }

  @Put("mail")
  mail(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.privacy.mail(actor, mailSettings(body));
  }

  @Get("export")
  @Header("Cache-Control", "no-store")
  async download(@CurrentActor() actor: Actor, @Res() res: Response) {
    const body = await this.privacy.download(actor);
    res.type("application/zip").attachment("gallery-os-my-data.zip").send(body);
  }

  @Patch()
  rename(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.privacy.rename(actor, text("name", body?.name, 100, true)!);
  }

  @Delete()
  askDeletion(@CurrentActor() actor: Actor) {
    return this.privacy.askDeletion(actor);
  }

  @Post("keep")
  @HttpCode(200)
  keep(@CurrentActor() actor: Actor) {
    return this.privacy.keepAccount(actor);
  }
}

/** The link at the end of an optional email. Opening it changes nothing, since mail scanners open links too. */
@Controller("v1/public/unsubscribe")
export class UnsubscribeController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get(":token")
  @Header("Cache-Control", "no-store")
  kind(@Param("token") token: string) {
    return { kind: this.privacy.muteKind(token) };
  }

  @Post(":token")
  @HttpCode(200)
  mute(@Param("token") token: string) {
    return this.privacy.mute(token);
  }
}
