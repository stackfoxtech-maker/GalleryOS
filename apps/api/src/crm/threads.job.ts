import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { Db } from "../db/db.service.js";

/** Hourly: a reminder to the managers when someone has waited a day for an answer. */
@Injectable()
export class ThreadsJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(db: Db) {
    this.poller = new Poller(new Logger(ThreadsJob.name), async () => void (await db.tx({}, (tx) => tx.query("SELECT tend_threads()"))), 3_600_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
