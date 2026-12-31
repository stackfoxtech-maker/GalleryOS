import { dayFromNow } from "../holds/hold-table";
import { money } from "../invoices/invoice";

export interface Payment {
  id: string;
  invoice_id: string;
  invoice_number: string;
  buyer_name: string;
  method: keyof typeof METHODS;
  amount_minor: number;
  refunded_minor: number;
  status: keyof typeof PAYMENT_STATUS;
  received_on: string;
  reference: string | null;
  note: string | null;
  receipt_number: string | null;
  /** Refunds go back through Razorpay by themselves. */
  refunds_online: boolean;
}

export interface Due {
  id: string;
  number: string;
  buyer_name: string;
  status: "issued" | "part_paid" | "paid" | "cancelled";
  total_minor: number;
  paid_minor: number;
  due_on: string | null;
  /** What should have been paid by now. */
  overdue_minor: number;
}

export const METHODS = { upi: "UPI", bank_transfer: "Bank transfer", card: "Card", netbanking: "Net banking", wallet: "Wallet", cheque: "Cheque", cash: "Cash" } as const;
export const PAYMENT_STATUS = { created: "Waiting", authorised: "Being processed", captured: "Received", failed: "Failed", refunded: "Refunded" } as const;

/** Amount, method, day and reference, for money coming in or going back. The key makes sending the form twice harmless. `online`: Razorpay sends it back the way it came, today. */
export function MoneyFields({ max, method, online = false }: { max: number; method?: Payment["method"]; online?: boolean }) {
  return (
    <>
      <input type="hidden" name="key" value={crypto.randomUUID()} />
      <div className="grid-3">
        <div className="field">
          <label htmlFor="amount">Amount (₹)</label>
          <input id="amount" name="amount" inputMode="decimal" defaultValue={max / 100} aria-describedby="amount-hint" required />
          <p id="amount-hint" className="hint">
            Up to {money(max)}
          </p>
        </div>
        {!online && <div className="field">
          <label htmlFor="method">Method</label>
          <select id="method" name="method" defaultValue={method ?? ""} required>
            <option value="" disabled>
              Choose
            </option>
            {Object.entries(METHODS).filter(([value]) => value !== "wallet").map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>}
        {!online && <div className="field">
          <label htmlFor="day">Date</label>
          <input id="day" name="day" type="date" max={dayFromNow(0)} defaultValue={dayFromNow(0)} required />
        </div>}
      </div>
      {online ? (
        <>
          <input type="hidden" name="method" value="bank_transfer" />
          <input type="hidden" name="day" value={dayFromNow(0)} />
        </>
      ) : <div className="field">
        <label htmlFor="reference">Reference (optional)</label>
        <input id="reference" name="reference" maxLength={100} aria-describedby="reference-hint" />
        <p id="reference-hint" className="hint">
          UTR, cheque number or card slip. Never a card number.
        </p>
      </div>}
    </>
  );
}
