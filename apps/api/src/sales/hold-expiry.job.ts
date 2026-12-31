import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { HoldsService } from "./holds.service.js";
import { OffersService } from "./offers.service.js";

/** Bible §28 jobs: "hold expiry, every minute", and offers that ran out. */
@Injectable()
export class HoldExpiryJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(holds: HoldsService, offers: OffersService) {
    this.poller = new Poller(new Logger(HoldExpiryJob.name), async () => void (await Promise.all([holds.settleDue(), offers.settleDue()])), 60_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
