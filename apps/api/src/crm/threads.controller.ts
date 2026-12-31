import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { AuthGuard, CurrentActor, UserGuard } from "../auth/auth.guard.js";
import { parseFile } from "../common/files.js";
import { oneOf, text, uuid } from "../common/input.js";
import type { Actor } from "../db/db.service.js";
import { pageNumber } from "../presence/presence.controller.js";
import { THREAD_QUEUES, ThreadsService, type NewMessage } from "./threads.service.js";

type Json = Record<string, unknown> | undefined;

/** {body, file?: {file_name, content}}, the file as base64, up to 3 MB. */
const message = (body: Json): NewMessage => ({ body: text("body", body?.body, 5000, true)!, file: body?.file ? parseFile(body.file) : null });

const send = async (res: Response, file: Promise<{ mime: string; name: string; data: Buffer }>) => {
  const { mime, name, data } = await file;
  res.type(mime).attachment(name).send(data);
};

/** S-ACC-04, the collector's side. */
@Controller("v1/me/threads")
@UseGuards(UserGuard)
export class MyThreadsController {
  constructor(private readonly threads: ThreadsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentActor() actor: Actor) {
    return this.threads.mine(actor);
  }

  @Get("files/:id")
  @Header("Cache-Control", "no-store")
  file(@CurrentActor() actor: Actor, @Param("id") id: string, @Res() res: Response) {
    return send(res, this.threads.file({ ...actor, tenantId: undefined }, uuid("id", id)));
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.threads.read(actor, uuid("id", id));
  }

  @Post(":id/messages")
  answer(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.threads.answer(actor, uuid("id", id), message(body));
  }

  @Post(":id/read")
  @HttpCode(200)
  markRead(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.threads.markRead(actor, uuid("id", id));
  }

  @Delete(":id")
  leave(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.threads.leave(actor, uuid("id", id));
  }
}

/** S-CRM-03, the gallery's side (bible: /v1/threads). */
@Controller("v1")
@UseGuards(AuthGuard)
export class ThreadsController {
  constructor(private readonly threads: ThreadsService) {}

  @Get("threads")
  list(@CurrentActor() actor: Actor, @Query("queue") queue: unknown, @Query("page") page: unknown) {
    return this.threads.list(actor, oneOf("queue", queue, THREAD_QUEUES, "waiting"), pageNumber(page));
  }

  @Get("threads/files/:id")
  @Header("Cache-Control", "no-store")
  file(@CurrentActor() actor: Actor, @Param("id") id: string, @Res() res: Response) {
    return send(res, this.threads.file(actor, uuid("id", id)));
  }

  @Get("threads/:id")
  get(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.threads.get(actor, uuid("id", id));
  }

  @Post("threads/:id/messages")
  reply(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.threads.reply(actor, uuid("id", id), message(body));
  }

  @Post("threads/:id/read")
  @HttpCode(200)
  read(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.threads.galleryRead(actor, uuid("id", id));
  }

  @Put("threads/:id/spam")
  spam(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.threads.spam(actor, uuid("id", id), body?.spam === true);
  }

  @Put("threads/:id/advisor")
  assign(@CurrentActor() actor: Actor, @Param("id") id: string, @Body() body: Json) {
    return this.threads.assign(actor, uuid("id", id), body?.advisor_id ? uuid("advisor_id", body.advisor_id) : null);
  }

  @Get("reply-templates")
  templates(@CurrentActor() actor: Actor) {
    return this.threads.templates(actor);
  }

  @Post("reply-templates")
  saveTemplate(@CurrentActor() actor: Actor, @Body() body: Json) {
    return this.threads.saveTemplate(actor, text("name", body?.name, 80, true)!, text("body", body?.body, 5000, true)!);
  }

  @Delete("reply-templates/:id")
  deleteTemplate(@CurrentActor() actor: Actor, @Param("id") id: string) {
    return this.threads.deleteTemplate(actor, uuid("id", id));
  }
}
