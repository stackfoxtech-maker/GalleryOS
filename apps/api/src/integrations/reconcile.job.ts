import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { PaymentLinksService } from "./payment-links.service.js";

/** §29.2 "daily reconciliation"; every minute it also closes links that no longer fit their invoice. */
@Injectable()
export class ReconcileJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(links: PaymentLinksService) {
    this.poller = new Poller(new Logger(ReconcileJob.name), () => links.work(() => this.poller.stopped), 60_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
