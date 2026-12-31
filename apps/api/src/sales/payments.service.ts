import { Injectable } from "@nestjs/common";
import { hasPermission, ownOnly, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { moneyAccount, nextNumber, post } from "../finance/ledger.js";
import { financialYear, today } from "../finance/tax.js";
import { ConnectionsService, NOT_CONNECTED } from "../integrations/connections.service.js";
import { indianDay, methodOf, ProviderError, type ProviderPayment, type ProviderRefund } from "../integrations/razorpay.js";

export const METHODS = ["upi", "bank_transfer", "card", "netbanking", "cheque", "cash"] as const;

export interface Money {
  /** Chosen by the form, so sending it twice records the money once. */
  key: string;
  amount: number;
  method: (typeof METHODS)[number];
  day: string;
  reference: string | null;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const FROM = `payments p JOIN invoices i ON i.id = p.invoice_id JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id)`;
const REFUNDED = "coalesce((SELECT sum(r.amount_minor) FROM refunds r WHERE r.payment_id = p.id), 0)::bigint AS refunded_minor";
/** Paid through the account that is connected now, so refunds go back through it. */
const ONLINE = "(p.provider = 'razorpay' AND EXISTS (SELECT 1 FROM integrations g WHERE g.provider = p.provider AND g.disconnected_at IS NULL AND g.connected_at <= p.created_at))";
const PAYMENT = `p.id, p.invoice_id, p.provider, p.method, p.amount_minor, p.status, p.received_on::text, p.reference, p.note, p.receipt_number, i.number AS invoice_number, i.buyer_name, ${REFUNDED},
  ${ONLINE} AS refunds_online`;

/** What the database refuses (guard_payment, guard_refund), in words. */
const REFUSED: Record<string, [string, string?]> = {
  invoice_not_open: ["This invoice takes no payments", "Only an issued invoice with money owed does"],
  more_than_owed: ["That is more than is owed", "Check the amount, or reload to see payments recorded since"],
  cash_limit: ["The law does not allow this much cash", "A buyer's cash in one day, and for one invoice, must stay under ₹2,00,000 (Income-tax Act 2025 s.186). Take the rest another way"],
  more_than_paid: ["That is more than is left of this payment"],
};
async function refusing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    const { code, message } = e as { code?: string; message: string };
    const known = code === "23514" && REFUSED[message];
    throw known ? new Problem(409, message, ...known) : e;
  }
}

/**
 * S-SAL-04: money in and out of invoices, a receipt for each payment, and the ledger entries behind them.
 * Money paid online comes in through payment-links.service.ts.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: Db,
    private readonly connections: ConnectionsService,
  ) {}

  list(actor: Actor, before: string | null) {
    return this.db.tx(actor, async (tx) => {
      const { rows } = await tx.query(`SELECT ${PAYMENT} FROM ${FROM} WHERE ${VISIBLE("$1")} AND ($2::uuid IS NULL OR p.id < $2) ORDER BY p.id DESC LIMIT 51`, [
        await this.reader(tx), before,
      ]);
      const page = rows.slice(0, 50);
      return { payments: page, next: rows.length > 50 ? page.at(-1)!.id : null };
    });
  }

  /** Invoices with money owed, and cancelled ones whose buyer is owed money back; the oldest due first. */
  due(actor: Actor, invoiceId: string | null) {
    return this.db.tx(actor, async (tx) => {
      const { rows } = await tx.query(
        `SELECT i.id, i.number, i.buyer_name, i.status, i.total_minor, i.due_on::text, x.paid AS paid_minor,
                (SELECT coalesce(sum(r.owed_minor), 0)::bigint FROM receivable_parts r WHERE r.invoice_id = i.id AND r.due_on < $3::date) AS overdue_minor
           FROM invoices i JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id), LATERAL (SELECT invoice_paid(i.id) AS paid) x
          WHERE ${VISIBLE("$1")} AND i.kind = 'tax_invoice' AND ($2::uuid IS NULL OR i.id = $2)
            AND (i.status IN ('issued','part_paid') OR (i.status = 'cancelled' AND x.paid > 0) OR x.paid > i.total_minor) ORDER BY i.due_on, i.id LIMIT 200`,
        [await this.reader(tx), invoiceId, today()],
      );
      return { invoices: rows };
    });
  }

  /** One payment, with what its printed receipt says. */
  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const { rows } = await tx.query(
        `SELECT ${PAYMENT}, i.supplier_name, i.supplier_address, i.gstin, i.buyer_address, i.total_minor AS invoice_total_minor, invoice_paid(i.id) AS invoice_paid_minor
           FROM ${FROM} WHERE p.id = $1 AND ${VISIBLE("$2")}`,
        [id, await this.reader(tx)],
      );
      if (!rows[0]) throw NOT_FOUND;
      const refunds = (await tx.query("SELECT id, amount_minor, method, refunded_on::text, reference, reason FROM refunds WHERE payment_id = $1 ORDER BY id", [id])).rows;
      return { ...rows[0], refunds };
    });
  }

  record(actor: Actor, invoiceId: string, money: Money, note: string | null) {
    return refusing(() =>
      this.db.tx(actor, async (tx) => {
        await requirePermission(tx, "finance.payment.record");
        const invoice = await this.invoice(tx, invoiceId);
        const known = (await tx.query("SELECT id, invoice_id, amount_minor, receipt_number FROM payments WHERE provider = 'offline' AND provider_ref = $1", [money.key])).rows[0];
        if (known) {
          if (known.invoice_id === invoiceId && known.amount_minor === money.amount) return { id: known.id, receipt_number: known.receipt_number };
          throw new Problem(409, "id_used", "This form was already used", "Reload the page to record another payment");
        }
        const id = uuidv7();
        const number = await nextNumber(tx, invoice.gstin, financialYear(today()), "receipt");
        await tx.query(
          `INSERT INTO payments (id, tenant_id, invoice_id, provider, provider_ref, method, amount_minor, status, captured_at, received_on, reference, note, receipt_number, created_by)
           VALUES ($1, app_tenant(), $2, 'offline', $9, $3, $4, 'captured', now(), $5, $6, $7, $8, app_user())`,
          [id, invoiceId, money.method, money.amount, money.day, money.reference, note, number, money.key],
        );
        await post(tx, "payment", id, money.day, { [moneyAccount(money.method)]: money.amount, receivable: -money.amount });
        await this.settle(tx, invoiceId);
        await audit(tx, "payment.record", "payment", id, { invoice_id: invoiceId, amount_minor: money.amount, method: money.method, receipt_number: number });
        return { id, receipt_number: number };
      }),
    );
  }

  /** §6.7: only those who may approve a refund make one. The invoice owes the money again, unless it was cancelled. */
  refund(actor: Actor, paymentId: string, money: Money, reason: string) {
    return this.db.tx(actor, (tx) => this.refundIn(tx, paymentId, money, reason));
  }

  refundIn(tx: Tx, paymentId: string, money: Money, reason: string) {
    return refusing(async () => {
      await requirePermission(tx, "finance.refund.approve");
      const found = (await tx.query("SELECT invoice_id FROM payments WHERE id = $1", [paymentId])).rows[0];
      if (!found) throw NOT_FOUND;
      await this.invoice(tx, found.invoice_id);
      const payment = (await tx.query(`SELECT p.invoice_id, p.amount_minor, p.method, p.provider_ref, ${ONLINE} AS online, ${REFUNDED} FROM payments p WHERE p.id = $1`, [paymentId])).rows[0];
      const known = (await tx.query("SELECT id, payment_id, amount_minor FROM refunds WHERE request_id = $1", [money.key])).rows[0];
      if (known) {
        if (known.payment_id === paymentId && known.amount_minor === money.amount) return { id: known.id };
        throw new Problem(409, "id_used", "This form was already used", "Reload the page to refund again");
      }
      if (!payment.online) return this.saveRefund(tx, paymentId, payment.invoice_id, money, reason, null);
      if (payment.refunded_minor + money.amount > payment.amount_minor) throw new Problem(409, "more_than_paid", ...REFUSED.more_than_paid!);
      const ref = await this.refundOnline(tx, payment.provider_ref, money, reason);
      return this.saveRefund(tx, paymentId, payment.invoice_id, { ...money, method: payment.method, day: today(), reference: ref }, reason, ref);
    });
  }

  /**
   * Sends the money back through Razorpay. The key makes a repeat harmless there too, and if saving fails after this,
   * their refund message records it (refundedThere).
   * shortcut: called with the invoice locked, for at most ten seconds; move it to a job if refunds become frequent.
   */
  private async refundOnline(tx: Tx, paymentRef: string, money: Money, reason: string): Promise<string> {
    const to = await this.connections.current(tx);
    if (!to) throw NOT_CONNECTED;
    try {
      const made = await this.connections.call<ProviderRefund>(to, "POST", `/payments/${encodeURIComponent(paymentRef)}/refund`, { amount: money.amount, notes: { reason: reason.slice(0, 200) } }, { "x-refund-idempotency": money.key });
      return made.id;
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      throw new Problem(409, "refund_refused", "Razorpay did not make the refund", e.message);
    }
  }

  private async saveRefund(tx: Tx, paymentId: string, invoiceId: string, money: Omit<Money, "method"> & { method: string }, reason: string, providerRef: string | null) {
    const id = uuidv7();
    await tx.query(
      `INSERT INTO refunds (id, tenant_id, payment_id, amount_minor, method, refunded_on, reference, reason, request_id, provider_ref, created_by)
       VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8, $9, app_user())`,
      [id, paymentId, money.amount, money.method, money.day, money.reference, reason, money.key, providerRef],
    );
    await tx.query("UPDATE payments SET status = 'refunded' WHERE id = $1 AND amount_minor = (SELECT sum(amount_minor) FROM refunds WHERE payment_id = $1)", [paymentId]);
    await post(tx, "refund", id, money.day, { receivable: money.amount, [providerRef ? "gateway" : moneyAccount(money.method)]: -money.amount });
    await this.settle(tx, invoiceId);
    await audit(tx, "payment.refund", "payment", paymentId, { refund_id: id, amount_minor: money.amount, method: money.method, reason });
    return { id };
  }

  // --- told by Razorpay, so nobody is signed in and the caller has checked where it comes from ------------------------

  /** AC-05: however often it is told, one payment and one journal. Money that came in is recorded even when the invoice has changed since. */
  async paidOnline(tx: Tx, invoiceId: string, p: ProviderPayment): Promise<boolean> {
    const invoice = (await tx.query<{ gstin: string | null }>("SELECT gstin FROM invoices WHERE id = $1 FOR UPDATE", [invoiceId])).rows[0]!;
    if ((await tx.query("SELECT 1 FROM payments WHERE provider = 'razorpay' AND provider_ref = $1", [p.id])).rowCount) return false;
    const id = uuidv7();
    const [day, method] = [indianDay(p.created_at), methodOf(p.method)];
    const number = await nextNumber(tx, invoice.gstin, financialYear(today()), "receipt");
    await tx.query(
      `INSERT INTO payments (id, tenant_id, invoice_id, provider, provider_ref, method, amount_minor, status, captured_at, received_on, reference, receipt_number)
       VALUES ($1, app_tenant(), $2, 'razorpay', $3, $4, $5, 'captured', to_timestamp($6), $7, $3, $8)`,
      [id, invoiceId, p.id, method, p.amount, p.created_at, day, number],
    );
    await post(tx, "payment", id, day, { gateway: p.amount, receivable: -p.amount });
    await this.settle(tx, invoiceId);
    await emit(tx, "payment.received", id);
    await audit(tx, "payment.online", "payment", id, { invoice_id: invoiceId, amount_minor: p.amount, method, receipt_number: number });
    return true;
  }

  /** A refund made in Razorpay itself, or one of ours whose saving failed. "too_much": the same money was also given back another way. */
  async refundedThere(tx: Tx, r: ProviderRefund): Promise<"known" | "not_ours" | "too_much" | "saved"> {
    const payment = (await tx.query("SELECT id, invoice_id, method, amount_minor FROM payments WHERE provider = 'razorpay' AND provider_ref = $1", [r.payment_id])).rows[0];
    if (!payment) return "not_ours";
    await tx.query("SELECT 1 FROM invoices WHERE id = $1 FOR UPDATE", [payment.invoice_id]); // waits for a refund being made here
    if ((await tx.query("SELECT 1 FROM refunds WHERE provider_ref = $1", [r.id])).rowCount) return "known";
    const before = (await tx.query<{ n: number }>("SELECT coalesce(sum(amount_minor), 0)::bigint AS n FROM refunds WHERE payment_id = $1", [payment.id])).rows[0]!.n;
    if (before + r.amount > payment.amount_minor) return "too_much";
    await this.saveRefund(tx, payment.id, payment.invoice_id, { key: uuidv7(), amount: r.amount, method: payment.method, day: indianDay(r.created_at), reference: r.id }, "Refunded in Razorpay", r.id);
    return "saved";
  }

  /** A payment the person may see. */
  async find(tx: Tx, id: string): Promise<{ receipt_number: string; buyer_name: string }> {
    const { rows } = await tx.query(`SELECT ${PAYMENT} FROM ${FROM} WHERE p.id = $1 AND ${VISIBLE("$2")}`, [id, await this.reader(tx)]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  /** Puts the invoice's status in step with its payments. */
  private async settle(tx: Tx, invoiceId: string) {
    await tx.query(
      `UPDATE invoices i SET status = s.status
         FROM (SELECT id, CASE WHEN invoice_paid(id) >= total_minor THEN 'paid' WHEN invoice_paid(id) > 0 THEN 'part_paid' ELSE 'issued' END AS status FROM invoices WHERE id = $1) s
        WHERE i.id = s.id AND i.status IN ('issued','part_paid','paid') AND i.status <> s.status`,
      [invoiceId],
    );
  }

  /** Locks the invoice first, always, so two payments or a payment and a credit note take turns. */
  private async invoice(tx: Tx, id: string): Promise<{ gstin: string | null }> {
    const { rows } = await tx.query<{ gstin: string | null }>(
      `SELECT i.gstin FROM invoices i JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) WHERE i.id = $1 AND ${VISIBLE("$2")} FOR UPDATE OF i`,
      [id, await this.reader(tx)],
    );
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  /** Whoever takes money, and whoever reads the books. True when only their own contacts' payments may be seen. */
  private async reader(tx: Tx): Promise<boolean> {
    const records = await hasPermission(tx, "finance.payment.record");
    if (!records) await requirePermission(tx, "finance.report.read");
    return (!records || (await ownOnly(tx, "finance.payment.record"))) && ownOnly(tx, "finance.report.read");
  }
}
