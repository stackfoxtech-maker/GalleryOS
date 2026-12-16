import { Module } from "@nestjs/common";
import { AuthGuard } from "./auth/auth.guard.js";
import { Db } from "./db/db.service.js";
import { HealthController } from "./health/health.controller.js";
import { NfcTagsController } from "./linkhub/nfc-tags.controller.js";
import { NfcTagsService } from "./linkhub/nfc-tags.service.js";
import { ShortLinksController, StoryController } from "./linkhub/short-links.controller.js";
import { ShortLinksService } from "./linkhub/short-links.service.js";

@Module({
  controllers: [HealthController, ShortLinksController, StoryController, NfcTagsController],
  providers: [Db, AuthGuard, ShortLinksService, NfcTagsService],
})
export class AppModule {}
