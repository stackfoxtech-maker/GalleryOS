import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Poller } from "../common/poller.js";
import { ConsignmentsService } from "./consignments.service.js";

/** Bible §28 jobs: "consignment expiry reminders", daily; asked hourly, so a restart does not skip a day. */
@Injectable()
export class AgreementReminderJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller: Poller;

  constructor(consignments: ConsignmentsService) {
    this.poller = new Poller(new Logger(AgreementReminderJob.name), () => consignments.remind(), 60 * 60_000);
  }

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }
}
