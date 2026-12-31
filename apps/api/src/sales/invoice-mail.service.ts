import { createHmac } from "node:crypto";
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { ownOnly, requirePermission } from "../access/access.js";
import { Poller } from "../common/poller.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { sealMatches } from "../consignments/document.js";
import { VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { financialYear, today } from "../finance/tax.js";
import { InvoicesService, placeName } from "./invoices.service.js";

/** FIN-022 ageing: days late, from. The first is what is not late yet. */
export const AGES = [0, 1, 31, 61, 91] as const;

export const invoiceLink = (id: string) => `${config.publicWebUrl}/i/${id}/${createHmac("sha256", config.fieldKey).update(`invoice:${id}`).digest("base64url").slice(0, 32)}`;

/**
 * S-SAL-02: totals and ageing, documents sent to the buyer by email, and reminders.
 * shortcut: one reminder schedule for every gallery (in due_notices), by email only; let galleries choose the days when they ask.
 */
@Injectable()
export class InvoiceMailService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(InvoiceMailService.name);
  private readonly poller = new Poller(this.log, () => this.notify(), 60 * 60_000);

  constructor(
    private readonly db: Db,
    private readonly invoices: InvoicesService,
  ) {}

  onApplicationBootstrap() {
    this.poller.start();
  }

  onModuleDestroy() {
    return this.poller.stop();
  }

  summary(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      const limited = await this.invoices.reader(tx);
      const mine = `invoices i JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id)`;
      const drafts = (await tx.query(`SELECT count(*)::int AS count, coalesce(sum(i.total_minor), 0)::bigint AS amount_minor FROM ${mine} WHERE i.kind = 'tax_invoice' AND i.status = 'draft' AND ${VISIBLE("$1")}`, [limited])).rows[0];
      const ages = (
        await tx.query(
          `SELECT a.days AS from_days, count(DISTINCT r.invoice_id)::int AS count, coalesce(sum(r.owed_minor), 0)::bigint AS amount_minor
             FROM unnest($2::int[]) a(days)
             LEFT JOIN (SELECT p.*, (SELECT max(d) FROM unnest($2::int[]) d WHERE d <= greatest($3::date - p.due_on, 0)) AS age
                          FROM receivable_parts p JOIN ${mine} ON i.id = p.invoice_id WHERE ${VISIBLE("$1")}) r ON r.age = a.days
            GROUP BY a.days ORDER BY a.days`,
          [limited, AGES, today()],
        )
      ).rows;
      const fy = financialYear(today());
      const paid = (
        await tx.query(
          `SELECT coalesce(sum(p.amount_minor - coalesce((SELECT sum(amount_minor) FROM refunds WHERE payment_id = p.id), 0)), 0)::bigint AS amount_minor, count(DISTINCT i.id)::int AS count
             FROM payments p JOIN ${mine} ON i.id = p.invoice_id WHERE p.status IN ('captured','refunded') AND p.received_on >= $2::date AND ${VISIBLE("$1")}`,
          [limited, `${fy.slice(0, 4)}-04-01`],
        )
      ).rows[0];
      return { drafts, ages, paid: { ...paid, fy } };
    });
  }

  /** Emails the buyer a private link to an issued document, or a reminder of what is owed on it. */
  send(actor: Actor, id: string, kind: "copy" | "reminder") {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.invoice.draft");
      const invoice = await this.invoices.visible(tx, id, true);
      if (invoice.status === "draft") throw new Problem(409, "not_issued", "This document is a draft", "Issue it first");
      const contact = (await tx.query("SELECT c.email, c.erasure_requested_at FROM contacts o JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) WHERE o.id = $1", [invoice.contact_id])).rows[0];
      if (contact.erasure_requested_at) throw new Problem(409, "erasure", "This person asked for their data to be deleted", "Write to them another way about this document");
      if (!contact.email) throw new Problem(409, "no_email", "The buyer has no email address", "Add it to their contact first");
      if (kind === "reminder" && !(await tx.query("SELECT 1 FROM receivable_parts WHERE invoice_id = $1", [id])).rowCount) throw new Problem(409, "nothing_owed", "Nothing is owed on this document");
      const recent = await tx.query("SELECT 1 FROM invoice_notices WHERE invoice_id = $1 AND kind = $2 AND created_at > now() - interval '10 minutes'", [id, kind]);
      if (recent.rowCount) throw new Problem(409, "just_sent", "This was sent a few minutes ago", "Wait ten minutes before sending it again");
      const notice = uuidv7();
      await tx.query("INSERT INTO invoice_notices (id, tenant_id, invoice_id, kind, created_by) VALUES ($1, app_tenant(), $2, $3, app_user())", [notice, id, kind]);
      await emit(tx, `invoice.${kind}`, notice);
      await audit(tx, kind === "copy" ? "invoice.send" : "invoice.remind", "invoice", id);
      return { id };
    });
  }

  /** Turns the automatic reminders for one invoice off or on again. */
  setReminders(actor: Actor, id: string, on: boolean) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.invoice.draft");
      await this.invoices.visible(tx, id);
      const { rowCount } = on
        ? await tx.query("DELETE FROM invoice_quiet WHERE invoice_id = $1", [id])
        : await tx.query("INSERT INTO invoice_quiet (invoice_id, tenant_id) VALUES ($1, app_tenant()) ON CONFLICT DO NOTHING", [id]);
      if (rowCount) await audit(tx, on ? "invoice.reminders_on" : "invoice.reminders_off", "invoice", id);
      return { id, on };
    });
  }

  /** For the buyer, who has no account: the link is the key. */
  open(id: string, seal: string) {
    if (!sealMatches(invoiceLink(id).split("/").at(-1)!, seal)) throw new Problem(404, "not_found", "Not found");
    return this.db.tx({}, async (tx) => {
      const found = (await tx.query("SELECT shared_invoice($1) AS i", [id])).rows[0].i;
      if (!found) throw new Problem(404, "not_found", "Not found");
      const place: string | null = found.document?.place_of_supply;
      return { ...found, document: found.document && { ...found.document, place: placeName(place) } };
    });
  }

  /** Asked hourly, by day in India: nobody wants a reminder at night. */
  async notify(hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }))): Promise<void> {
    if (hour < 9 || hour >= 20) return;
    for (let sent = -1; sent !== 0; ) {
      sent = 0;
      const { rows } = await this.db.tx({}, (tx) => tx.query<{ tenant_id: string; invoice_id: string; kind: string; due_on: string; step: number }>("SELECT tenant_id, invoice_id, kind, due_on::text, step FROM due_notices()"));
      for (const n of rows) {
        const done = this.db.tx({ tenantId: n.tenant_id }, async (tx) => {
          const id = uuidv7();
          const { rowCount } = await tx.query(
            "INSERT INTO invoice_notices (id, tenant_id, invoice_id, kind, due_on, step) VALUES ($1, app_tenant(), $2, $3, $4, $5) ON CONFLICT DO NOTHING",
            [id, n.invoice_id, n.kind, n.due_on, n.step],
          );
          if (rowCount) await emit(tx, `invoice.${n.kind}`, id);
          return rowCount ?? 0;
        });
        sent += await done.catch((e) => (this.log.error(`invoice ${n.invoice_id}: ${e.message}`), 0));
      }
    }
  }
}
