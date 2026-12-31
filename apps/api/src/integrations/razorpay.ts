import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import type { Account } from "../finance/ledger.js";

export interface Keys {
  keyId: string;
  secret: string;
}

/** What Razorpay answered instead. `status` 0: it did not answer, so the request may still have been carried out. */
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** One call to Razorpay's API. shortcut: no retries here; callers repeat with the same key, or the job asks again. */
export async function razorpay<T>(keys: Keys, method: "GET" | "POST", path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let status = 0;
  let answer: unknown;
  try {
    const res = await fetch(`${config.razorpayUrl}/v1${path}`, {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.secret}`).toString("base64")}`, ...(body !== undefined && { "content-type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    status = res.status;
    answer = await res.json();
  } catch (e) {
    throw new ProviderError(status, status ? `Razorpay answered ${status}` : `Razorpay did not answer: ${(e as Error).name}`);
  }
  if (status >= 200 && status < 300) return answer as T;
  const why = (answer as { error?: { description?: unknown } } | null)?.error?.description;
  throw new ProviderError(status, typeof why === "string" ? why.slice(0, 300) : `Razorpay answered ${status}`);
}

/** §29.2: HMAC-SHA256 of the body exactly as it came, in hex. */
export function signed(raw: Buffer, secret: string, signature: string): boolean {
  const wanted = createHmac("sha256", secret).update(raw).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export interface ProviderPayment {
  id: string;
  amount: number;
  currency: string;
  status: string;
  method: string;
  created_at: number;
}
export interface ProviderRefund {
  id: string;
  payment_id: string;
  amount: number;
  status: string;
  created_at: number;
}
export interface ProviderLink {
  id: string;
  short_url: string;
  status: string;
  reference_id: string;
  payments: { payment_id: string }[] | null;
}
/** A line of the settlement report. Amounts are in paise; `fee` includes `tax`. */
export interface ReportItem {
  entity_id: string;
  type: string;
  amount: number;
  credit: number;
  debit: number;
  tax: number | null;
  currency: string;
  settlement_id: string | null;
  /** The payment a refund is of. */
  payment_id: string | null;
  created_at: number;
  settled: boolean;
  settled_at: number | null;
}

/** Their name for how someone paid, as ours. */
export const methodOf = (theirs: string) => ({ upi: "upi", netbanking: "netbanking", wallet: "wallet", bank_transfer: "bank_transfer" })[theirs] ?? "card"; // card and emi

export const indianDay = (seconds: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(seconds * 1000);

/**
 * What settling a payment or refund does to the books: the bank gets what arrived, the provider's balance goes down by
 * the full amount, and the difference is its fee, with the GST in it apart. Null when the figures make no sense.
 */
export function settlement(item: { type: string; amount_minor: number; credit_minor: number; debit_minor: number; tax_minor: number }): Partial<Record<Account, number>> | null {
  const bank = item.credit_minor - item.debit_minor;
  const gateway = item.type === "payment" ? -item.amount_minor : item.amount_minor;
  const fee = -bank - gateway;
  if (fee < 0 || item.tax_minor < 0 || item.tax_minor > fee) return null;
  return { bank, gateway, gateway_fees: fee - item.tax_minor, gateway_gst: item.tax_minor };
}
