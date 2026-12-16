import { Module } from "@nestjs/common";
import { AuthGuard } from "./auth/auth.guard.js";
import { Db } from "./db/db.service.js";
import { HealthController } from "./health/health.controller.js";
import { ShortLinksController, StoryController } from "./linkhub/short-links.controller.js";
import { ShortLinksService } from "./linkhub/short-links.service.js";

@Module({
  controllers: [HealthController, ShortLinksController, StoryController],
  providers: [Db, AuthGuard, ShortLinksService],
})
export class AppModule {}
