import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { HoldsService } from "./holds.service.js";

/** Bible §28 jobs: "hold expiry, every minute". */
@Injectable()
export class HoldExpiryJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(holds: HoldsService) {
    this.poller = new Poller(new Logger(HoldExpiryJob.name), () => holds.settleDue(), 60_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
