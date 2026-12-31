import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../lib/console";
import { day, money } from "../invoices/invoice";
import { ActionForm } from "../../action-form";
import { resolveItem } from "./actions";
import { METHODS, PAYMENT_STATUS, type Due, type Payment } from "./payment";

export const metadata: Metadata = { title: "Payments · Gallery OS" };

interface Item {
  id: string;
  provider_ref: string;
  type: string;
  settlement_ref: string | null;
  amount_minor: number;
  net_minor: number;
  day: string;
  note: string | null;
}
const ITEMS: Record<string, string> = {
  payment: "A payment that is not recorded here. If it was for one of your invoices, record it on that invoice.",
  refund: "A refund that is not recorded here.",
  refund_failed: "Razorpay could not make this refund, although it is recorded here. Send the money another way.",
  refund_extra: "Refunded in Razorpay as well as here: more than was paid went back.",
  adjustment: "A correction by Razorpay.",
  transfer: "A transfer to another account.",
};

/** S-SAL-04: who owes what, and every payment received. */
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !(can("finance.payment.record") || can("finance.report.read"))) redirect("/app");
  const { before } = await searchParams;
  const tenant = { tenant: gallery.id };
  const [{ invoices }, { payments, next }, { items }] = await Promise.all([
    api<{ invoices: Due[] }>("/v1/payments/due", tenant),
    api<{ payments: Payment[]; next: string | null }>(`/v1/payments${before ? `?before=${encodeURIComponent(before)}` : ""}`, tenant),
    // Not for people who only see their own contacts' payments.
    before ? { items: [] } : api<{ items: Item[] }>("/v1/payment-links/unmatched", tenant).catch((e) => {
      if (e instanceof ApiError && e.status === 403) return { items: [] };
      throw e;
    }),
  ]);
  const back = invoices.filter((i) => i.status === "cancelled" || i.paid_minor > i.total_minor);
  const owed = invoices.filter((i) => !back.includes(i));
  const sum = (rows: Due[]) => rows.reduce((n, i) => n + i.total_minor - i.paid_minor, 0);

  return (
    <>
      <h1>Payments</h1>
      {!before && (
        <section className="card" aria-labelledby="owed">
          <h2 id="owed">Owed to you: {money(sum(owed))}</h2>
          {owed.some((i) => i.overdue_minor) && <p className="error">Overdue: {money(owed.reduce((n, i) => n + i.overdue_minor, 0))}</p>}
          {owed.length === 0 ? (
            <p className="hint">No invoice is waiting for money.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th scope="col">Invoice</th>
                  <th scope="col">Buyer</th>
                  <th scope="col">Owed</th>
                  <th scope="col">Due</th>
                  <th scope="col">Payment</th>
                </tr>
              </thead>
              <tbody>
                {owed.map((i) => (
                  <tr key={i.id}>
                    <td>{i.number}</td>
                    <td>{i.buyer_name}</td>
                    <td>
                      {money(i.total_minor - i.paid_minor)}
                      {i.paid_minor > 0 && <span className="hint"> of {money(i.total_minor)}</span>}
                    </td>
                    <td className={i.overdue_minor ? "error" : undefined}>
                      {i.due_on && day(i.due_on)}
                      {i.overdue_minor > 0 && `, ${money(i.overdue_minor)} overdue`}
                    </td>
                    <td>
                      {can("finance.payment.record") && (
                        <Link href={`/app/payments/new?invoice=${i.id}`}>
                          Record<span className="visually-hidden"> a payment for {i.number}</span>
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {!before && back.length > 0 && (
        <section className="card" aria-labelledby="back">
          <h2 id="back">To give back</h2>
          <p>These invoices were cancelled after money came in, or paid twice. Open the payment to refund it.</p>
          <ul>
            {back.map((i) => (
              <li key={i.id}>
                {i.number}, {i.buyer_name}: {money(i.status === "cancelled" ? i.paid_minor : i.paid_minor - i.total_minor)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {items.length > 0 && (
        <section className="card stack" aria-labelledby="unmatched">
          <h2 id="unmatched">To look at: {items.length}</h2>
          <p className="hint">Lines of Razorpay&apos;s reports that nothing here explains.</p>
          {items.map((i) => (
            <div key={i.id} className="invoice-line">
              <p>
                <strong>{money(i.amount_minor)}</strong> on {day(i.day)} <span className="hint">{[i.provider_ref, i.settlement_ref, i.note].filter(Boolean).join(" · ")}</span>
                <br />
                {ITEMS[i.type] ?? "A line of another kind."}
              </p>
              <ActionForm action={resolveItem.bind(null, i.id)} className="inline">
                <label htmlFor={`note-${i.id}`} className="visually-hidden">
                  What it was
                </label>
                <input id={`note-${i.id}`} name="note" maxLength={500} placeholder="What it was, e.g. a sale in our web shop" required />
                <button type="submit" className="button-quiet">
                  Clear
                </button>
              </ActionForm>
            </div>
          ))}
        </section>
      )}
      <h2>Received</h2>
      {payments.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Receipt</th>
              <th scope="col">For</th>
              <th scope="col">Amount</th>
              <th scope="col">Method</th>
              <th scope="col">Status</th>
              <th scope="col">Date</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/app/payments/${p.id}`}>{p.receipt_number ?? "Payment"}</Link>
                </td>
                <td>
                  {p.invoice_number}, {p.buyer_name}
                </td>
                <td>{money(p.amount_minor)}</td>
                <td>
                  {METHODS[p.method]}
                  {p.reference && <span className="hint"> {p.reference}</span>}
                </td>
                <td>{p.refunded_minor > 0 && p.status === "captured" ? `${money(p.refunded_minor)} refunded` : PAYMENT_STATUS[p.status]}</td>
                <td>{day(p.received_on)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">Nothing yet.</p>
      )}
      {next && (
        <p>
          <Link href={`/app/payments?before=${next}`}>Older payments</Link>
        </p>
      )}
    </>
  );
}
