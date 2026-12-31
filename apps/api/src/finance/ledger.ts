import type { Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { documentNumber } from "./tax.js";

export type Account = "receivable" | "sales" | "cgst" | "sgst" | "igst" | "cash" | "bank" | "artist_share" | "tds_payable" | "gateway" | "gateway_fees" | "gateway_gst";

/** Posts one balanced journal. Positive amounts are debits, negative ones credits; the database refuses a journal that does not add up to zero. A day in a locked month counts in the next open one. */
export async function post(tx: Tx, source: "invoice" | "payment" | "refund" | "payout" | "settlement", sourceId: string, day: string, amounts: Partial<Record<Account, number>>) {
  const journal = uuidv7();
  for (const [account, amount] of Object.entries(amounts)) {
    if (!amount) continue;
    await tx.query(
      `INSERT INTO ledger_entries (id, tenant_id, journal_id, account, debit_minor, credit_minor, source, source_id, entry_on)
       VALUES ($1, app_tenant(), $2, $3, greatest($4::bigint, 0), greatest(-$4::bigint, 0), $5, $6, greatest($7::date, books_open_from(app_tenant())))`,
      [uuidv7(), journal, account, amount, source, sourceId, day],
    );
  }
}

/** Where money paid this way arrives. */
export const moneyAccount = (method: string): Account => (method === "cash" ? "cash" : "bank");

/** AC-06: the next number, with no gap: the row stays locked until this transaction commits, and a failed one gives it back. */
export async function nextNumber(tx: Tx, gstin: string | null, fy: string, kind: string): Promise<string> {
  const { rows } = await tx.query<{ n: number }>(
    `INSERT INTO invoice_series (tenant_id, gstin, fy, kind, next_no) VALUES (app_tenant(), coalesce($1, ''), $2, $3, 2)
     ON CONFLICT (tenant_id, gstin, fy, kind) DO UPDATE SET next_no = invoice_series.next_no + 1 RETURNING next_no - 1 AS n`,
    [gstin, fy, kind],
  );
  return documentNumber(kind, fy, rows[0]!.n);
}
