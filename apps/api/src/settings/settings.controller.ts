import { Body, Controller, Get, Header, Param, Post, Put, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { text, uuid } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { SettingsService, type GalleryDetails, type LocationDetails } from "./settings.service.js";
import { validGstin, validPan } from "./tax-ids.js";

type Body = Record<string, unknown> | undefined;

function name(value: unknown): string {
  const v = text("name", value, 100, true)!.replace(/\s+/g, " ");
  if (v.length < 2) invalid("name must be 2 to 100 characters");
  return v;
}

function languages(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) invalid("languages must list 1 to 12 language codes");
  try {
    return Intl.getCanonicalLocales(value as string[]);
  } catch {
    return invalid("languages must be language codes such as en or hi");
  }
}

function galleryDetails(body: Body): GalleryDetails {
  const pan = text("pan", body?.pan, 10)?.toUpperCase() ?? null;
  if (pan && !validPan(pan)) invalid("pan must be 5 letters, 4 digits and a letter");
  const currency = typeof body?.currency === "string" ? body.currency.toUpperCase() : "";
  if (!Intl.supportedValuesOf("currency").includes(currency)) invalid("currency must be an ISO 4217 code such as INR");
  return { name: name(body?.name), legal_name: text("legal_name", body?.legal_name, 200), pan, currency, languages: languages(body?.languages) };
}

function locationDetails(body: Body): LocationDetails {
  const gstin = text("gstin", body?.gstin, 15)?.toUpperCase() ?? null;
  if (gstin && !validGstin(gstin)) invalid("gstin is not a valid GSTIN");
  return { name: name(body?.name), address: text("address", body?.address, 500), gstin, hours: text("hours", body?.hours, 200) };
}

/** S-SET-01 gallery settings (bible: /v1/settings). */
@Controller("v1")
@UseGuards(AuthGuard)
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get("settings")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor) {
    return this.settings.get(actor);
  }

  @Put("settings")
  update(@CurrentActor() actor: Actor, @Body() body: Body) {
    return this.settings.update(actor, galleryDetails(body));
  }

  @Post("locations")
  addLocation(@CurrentActor() actor: Actor, @Body() body: Body) {
    const kind = body?.kind;
    if (kind !== "gallery" && kind !== "storage") invalid("kind must be gallery or storage");
    return this.settings.addLocation(actor, kind, locationDetails(body));
  }

  @Put("locations/:id")
  updateLocation(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Body) {
    return this.settings.updateLocation(actor, uuid("id", id), locationDetails(body));
  }
}
