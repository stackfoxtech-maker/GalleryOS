import { Body, Controller, Delete, Get, Header, Param, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { parseFile } from "../common/files.js";
import { oneOf, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { FilesService, RECORD_KINDS } from "./files.service.js";

type Json = Record<string, unknown> | undefined;
const of = (from: Json) => ({ kind: oneOf("record", from?.record, RECORD_KINDS), id: uuid("record_id", from?.record_id) });

/** Files with a work, an artist or a contact (PRV-002). */
@Controller("v1/files")
@UseGuards(AuthGuard)
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor, @Query() query: Json) {
    return this.files.list(actor, of(query));
  }

  /** {record, record_id, label, file: {file_name, content}}, the file as base64, up to 3 MB. */
  @Post()
  add(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.files.add(actor, of(body), text("label", body?.label, 120), parseFile(body?.file));
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async read(@CurrentActor() actor: Actor, @Param("id") id: string, @Res() res: Response) {
    const { mime, name, data } = await this.files.read(actor, uuid("id", id));
    res.type(mime).attachment(name).send(data);
  }

  @Delete(":id")
  remove(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.files.remove(actor, uuid("id", id));
  }
}
