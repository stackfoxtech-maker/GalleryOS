import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { PayoutsService } from "../payouts/payouts.service.js";
import { ConsignmentsService } from "./consignments.service.js";

/** Bible §28 jobs: "consignment expiry reminders" and payouts that fall due, daily; asked hourly, so a restart does not skip a day. */
@Injectable()
export class AgreementReminderJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(consignments: ConsignmentsService, payouts: PayoutsService) {
    this.poller = new Poller(new Logger(AgreementReminderJob.name), async () => void (await Promise.all([consignments.remind(), payouts.announce()])), 60 * 60_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
