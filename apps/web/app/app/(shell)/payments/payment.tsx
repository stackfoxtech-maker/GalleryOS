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
}

export interface Due {
  id: string;
  number: string;
  buyer_name: string;
  status: "issued" | "part_paid" | "cancelled";
  total_minor: number;
  paid_minor: number;
  due_on: string | null;
  overdue: boolean;
}

export const METHODS = { upi: "UPI", bank_transfer: "Bank transfer", card: "Card", netbanking: "Net banking", cheque: "Cheque", cash: "Cash" } as const;
export const PAYMENT_STATUS = { created: "Waiting", authorised: "Being processed", captured: "Received", failed: "Failed", refunded: "Refunded" } as const;

/** Amount, method, day and reference, for money coming in or going back. The key makes sending the form twice harmless. */
export function MoneyFields({ max, method }: { max: number; method?: Payment["method"] }) {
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
        <div className="field">
          <label htmlFor="method">Method</label>
          <select id="method" name="method" defaultValue={method ?? ""} required>
            <option value="" disabled>
              Choose
            </option>
            {Object.entries(METHODS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="day">Date</label>
          <input id="day" name="day" type="date" max={dayFromNow(0)} defaultValue={dayFromNow(0)} required />
        </div>
      </div>
      <div className="field">
        <label htmlFor="reference">Reference (optional)</label>
        <input id="reference" name="reference" maxLength={100} aria-describedby="reference-hint" />
        <p id="reference-hint" className="hint">
          UTR, cheque number or card slip. Never a card number.
        </p>
      </div>
    </>
  );
}
