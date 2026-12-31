import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { Db } from "../db/db.service.js";

/** Hourly: a post for each show that opens in the next hours, and forgetting old views. */
@Injectable()
export class FeedJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(db: Db) {
    this.poller = new Poller(new Logger(FeedJob.name), async () => void (await db.tx({}, (tx) => tx.query("SELECT tend_feed()"))), 3_600_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
