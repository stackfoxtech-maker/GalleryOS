import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { Problem } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { normalizeCode } from "./code.js";
import { NfcTagsService } from "./nfc-tags.service.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalid(detail: string): never {
  throw new Problem(400, "invalid_request", "The request is not valid", detail);
}

function code(value: unknown): string {
  const normalized = typeof value === "string" ? normalizeCode(value) : null;
  return normalized ?? invalid("code must be a short link code");
}

/** Reader apps show UIDs as 04A1B2C3D4E5F6, 04:A1:B2:… or 04 A1 B2 …; all are accepted. */
function uid(value: unknown): string {
  const normalized = typeof value === "string" ? value.replace(/[\s:-]/g, "").toUpperCase() : "";
  return /^[0-9A-F]{14}$/.test(normalized) ? normalized : invalid("uid must be the tag's 7-byte UID in hex");
}

/** Console: register secure (NTAG 424 DNA) tags for a short link, list them and retire them. */
@Controller("v1/nfc-tags")
@UseGuards(AuthGuard)
export class NfcTagsController {
  constructor(private readonly tags: NfcTagsService) {}

  @Post()
  @Header("Cache-Control", "no-store") // the response carries the tag's keys
  async register(@CurrentActor() actor: Actor, @Body() body: Record<string, unknown> | undefined, @Res({ passthrough: true }) res: Response) {
    const { tag, created } = await this.tags.register(actor, code(body?.code), uid(body?.uid));
    res.status(created ? 201 : 200);
    return tag;
  }

  @Get()
  list(@CurrentActor() actor: Actor, @Query("code") value: unknown) {
    return this.tags.list(actor, code(value));
  }

  @Post(":id/retire")
  @HttpCode(200)
  retire(@CurrentActor() actor: Actor, @Param("id") id: string) {
    if (!UUID.test(id)) throw new Problem(404, "nfc_tag_not_found", "No such NFC tag");
    return this.tags.retire(actor, id.toLowerCase());
  }
}
