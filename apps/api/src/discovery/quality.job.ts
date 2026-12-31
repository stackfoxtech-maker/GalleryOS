import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { Db } from "../db/db.service.js";

/** Hourly: the quality score that lists sort by (§11.3). */
@Injectable()
export class QualityJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(db: Db) {
    this.poller = new Poller(new Logger(QualityJob.name), async () => void (await db.tx({}, (tx) => tx.query("SELECT refresh_quality()"))), 3_600_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
