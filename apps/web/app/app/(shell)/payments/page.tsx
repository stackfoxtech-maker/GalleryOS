import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { day, money } from "../invoices/invoice";
import { METHODS, PAYMENT_STATUS, type Due, type Payment } from "./payment";

export const metadata: Metadata = { title: "Payments · Gallery OS" };

/** S-SAL-04: who owes what, and every payment received. */
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !(can("finance.payment.record") || can("finance.report.read"))) redirect("/app");
  const { before } = await searchParams;
  const tenant = { tenant: gallery.id };
  const [{ invoices }, { payments, next }] = await Promise.all([
    api<{ invoices: Due[] }>("/v1/payments/due", tenant),
    api<{ payments: Payment[]; next: string | null }>(`/v1/payments${before ? `?before=${encodeURIComponent(before)}` : ""}`, tenant),
  ]);
  const owed = invoices.filter((i) => i.status !== "cancelled");
  const back = invoices.filter((i) => i.status === "cancelled");
  const sum = (rows: Due[]) => rows.reduce((n, i) => n + i.total_minor - i.paid_minor, 0);

  return (
    <>
      <h1>Payments</h1>
      {!before && (
        <section className="card" aria-labelledby="owed">
          <h2 id="owed">Owed to you: {money(sum(owed))}</h2>
          {owed.some((i) => i.overdue) && <p className="error">Overdue: {money(sum(owed.filter((i) => i.overdue)))}</p>}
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
                    <td className={i.overdue ? "error" : undefined}>
                      {i.due_on && day(i.due_on)}
                      {i.overdue && ", overdue"}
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
          <p>These invoices were cancelled after money came in. Open the payment to refund it.</p>
          <ul>
            {back.map((i) => (
              <li key={i.id}>
                {i.number}, {i.buyer_name}: {money(i.paid_minor)}
              </li>
            ))}
          </ul>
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
