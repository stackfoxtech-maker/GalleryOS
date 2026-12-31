import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { Db } from "../db/db.service.js";

/** Every minute: warns the people on call before a deadline passes (S-ADM-04), and closes decisions nobody can appeal any more. */
@Injectable()
export class ModerationJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(db: Db) {
    this.poller = new Poller(new Logger(ModerationJob.name), async () => void (await db.tx({}, (tx) => tx.query("SELECT tend_moderation()"))), 60_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
