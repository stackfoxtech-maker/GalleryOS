import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { Db } from "../db/db.service.js";

/** Hourly: closes requests the gallery never completed and wipes documents past their retention date (§11.2). */
@Injectable()
export class TidyJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(db: Db) {
    this.poller = new Poller(new Logger(TidyJob.name), async () => void (await db.tx({}, (tx) => tx.query("SELECT tidy_verification()"))), 3_600_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
