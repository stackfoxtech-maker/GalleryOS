import { Logger } from "@nestjs/common";

/** Runs a job again and again, `everyMs` after the last run ended. A failure is logged and the next run still comes. */
export class Poller {
  private timer?: NodeJS.Timeout;
  private running: Promise<void> = Promise.resolve();
  stopped = false;

  constructor(
    private readonly log: Logger,
    private readonly job: () => Promise<void>,
    private readonly everyMs: number,
  ) {}

  start(): void {
    this.running = this.job()
      .catch((e) => this.log.error(e instanceof Error ? e.message : e))
      .then(() => {
        if (!this.stopped) this.timer = setTimeout(() => this.start(), this.everyMs);
      });
  }

  /** Waits for a run in progress, so it can finish before the database closes. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }
}
