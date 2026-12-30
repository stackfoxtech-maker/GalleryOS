import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { createTransport, type Transporter } from "nodemailer";
import { config } from "../config.js";
import { Db, type Tx } from "../db/db.service.js";
import { enquiryEmail, invitationEmail, type Email, type EnquiryDetails } from "./messages.js";

const POLL_MS = 5000;

interface OutboxEvent {
  event_id: string;
  tenant_id: string;
  type: string;
  aggregate_id: string;
  attempts: number;
}

/** What each event sends; null when there is no longer anything to say. */
const EVENTS: Record<string, (tx: Tx, id: string) => Promise<Email | null>> = {
  async "invitation.sent"(tx, id) {
    const { rows } = await tx.query<{ email: string; gallery: string; role: string; expires_at: Date }>(
      `SELECT i.email, t.name AS gallery, r.name AS role, i.expires_at
         FROM invitations i JOIN tenants t ON t.id = i.tenant_id JOIN roles r ON r.id = i.role_id
        WHERE i.id = $1 AND i.status = 'pending' AND i.expires_at > now()`,
      [id],
    );
    return rows[0] ? invitationEmail(rows[0], config.publicWebUrl) : null;
  },

  /** shortcut: goes to everyone who can answer enquiries; send it to the assigned advisor once enquiries have one. */
  async "enquiry.received"(tx, id) {
    const { rows } = await tx.query<EnquiryDetails>(
      `SELECT e.id, e.message, c.full_name AS name, c.email, c.phone, a.title AS artwork
         FROM enquiries e JOIN contacts c ON c.id = e.contact_id LEFT JOIN artworks a ON a.id = e.artwork_id
        WHERE e.id = $1`,
      [id],
    );
    const staff = await tx.query<{ email: string }>(
      `SELECT DISTINCT u.email FROM memberships m JOIN users u ON u.id = m.user_id
         JOIN member_roles mr ON mr.membership_id = m.id JOIN role_permissions rp ON rp.role_id = mr.role_id
        WHERE m.tenant_id = app_tenant() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now())
          AND rp.permission_key = 'crm.contact.write' AND rp.mode = 'allow'
          AND u.email IS NOT NULL AND u.deleted_at IS NULL`,
    );
    if (!rows[0] || !staff.rowCount) return null;
    return enquiryEmail(rows[0], staff.rows.map((s) => s.email), config.publicWebUrl);
  },
};

/**
 * Sends the outbox's emails (§12.9). An event may be sent twice if the API dies between sending and closing it.
 * shortcut: polls inside the API; move it to the bible's worker service when jobs slow requests down.
 */
@Injectable()
export class EmailService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(EmailService.name);
  private transport?: Transporter;
  private timer?: NodeJS.Timeout;
  private running: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(private readonly db: Db) {}

  onApplicationBootstrap() {
    if (!config.email) return this.log.warn("SMTP_URL is not set: emails wait in the outbox");
    // Together well under claim_outbox's one-minute first lease, or an event could be sent twice.
    this.transport = createTransport({ url: config.email.smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
    this.poll();
  }

  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
    this.transport?.close();
  }

  private poll() {
    this.running = this.drain()
      .catch((e) => this.log.error(`outbox: ${e instanceof Error ? e.message : e}`))
      .then(() => {
        if (!this.stopped) this.timer = setTimeout(() => this.poll(), POLL_MS);
      });
  }

  private async drain() {
    while (!this.stopped) {
      const event = await this.db.tx({}, async (tx) =>
        (await tx.query<OutboxEvent>("SELECT * FROM claim_outbox($1)", [Object.keys(EVENTS)])).rows[0],
      );
      if (!event) return;
      let error: string | null = null;
      try {
        const email = await this.db.tx({ tenantId: event.tenant_id }, (tx) => EVENTS[event.type]!(tx, event.aggregate_id));
        if (email) await this.transport!.sendMail({ from: config.email!.from, ...email });
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        this.log.error(`${event.type} ${event.event_id}, try ${event.attempts}: ${error}`);
      }
      await this.db.tx({}, (tx) => tx.query("SELECT finish_outbox($1, $2)", [event.event_id, error]));
    }
  }
}
