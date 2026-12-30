import { Module } from "@nestjs/common";
import { GalleriesController, MeController } from "./account/account.controller.js";
import { AccountService } from "./account/account.service.js";
import { AuthGuard, UserGuard } from "./auth/auth.guard.js";
import { Db } from "./db/db.service.js";
import { HealthController } from "./health/health.controller.js";
import { NfcTagsController } from "./linkhub/nfc-tags.controller.js";
import { NfcTagsService } from "./linkhub/nfc-tags.service.js";
import { ShortLinksController, StoryController } from "./linkhub/short-links.controller.js";
import { ShortLinksService } from "./linkhub/short-links.service.js";
import { MembersController, MyInvitationsController } from "./members/members.controller.js";
import { MembersService } from "./members/members.service.js";
import { SettingsController } from "./settings/settings.controller.js";
import { SettingsService } from "./settings/settings.service.js";

@Module({
  controllers: [
    HealthController,
    ShortLinksController,
    StoryController,
    NfcTagsController,
    MeController,
    GalleriesController,
    SettingsController,
    MembersController,
    MyInvitationsController,
  ],
  providers: [Db, AuthGuard, UserGuard, AccountService, ShortLinksService, NfcTagsService, SettingsService, MembersService],
})
export class AppModule {}
