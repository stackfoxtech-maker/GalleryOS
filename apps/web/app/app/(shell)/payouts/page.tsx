import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { day, money } from "../invoices/invoice";
import { STATUS, type PayoutRow } from "./payout";

export const metadata: Metadata = { title: "Payouts · Gallery OS" };

export interface PayeeRow {
  id: string;
  name: string;
  due_minor: number;
  later_minor: number;
  held_minor: number;
  pay_by: string | null;
  late: boolean;
}

/** S-FIN-01: who is owed what for sold works, and every statement. */
export default async function PayoutsPage() {
  const { gallery } = await getContext();
  if (!gallery || !["finance.payout.prepare", "finance.payout.release"].some((p) => gallery.permissions.includes(p))) redirect("/app");
  const { payees, payouts } = await api<{ payees: PayeeRow[]; payouts: (PayoutRow & { payee_name: string })[] }>("/v1/payouts", { tenant: gallery.id });

  return (
    <>
      <h1>Payouts</h1>
      <section className="card" aria-labelledby="due">
        <h2 id="due">Due now: {money(payees.reduce((n, p) => n + Math.max(p.due_minor, 0), 0))}</h2>
        {payees.length === 0 ? (
          <p>Nobody is owed anything. When a consigned work is sold, its owner’s share appears here. It falls due once the buyer has paid in full and the days for a return have passed.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">Artist or owner</th>
                <th scope="col">Due now</th>
                <th scope="col">Pay by</th>
                <th scope="col">Not yet due</th>
                <th scope="col">Held</th>
              </tr>
            </thead>
            <tbody>
              {payees.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link href={`/app/payouts/to/${p.id}`}>{p.name}</Link>
                  </td>
                  <td data-label="Due now: ">{p.due_minor < 0 ? `Owes ${money(-p.due_minor)}` : p.due_minor ? money(p.due_minor) : "—"}</td>
                  <td data-label="Pay by: ">
                    {p.pay_by ? day(p.pay_by) : "—"}
                    {p.late && <span className="error"> Late</span>}
                  </td>
                  <td data-label="Not yet due: ">{p.later_minor ? money(p.later_minor) : "—"}</td>
                  <td data-label="Held: ">{p.held_minor ? money(p.held_minor) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <h2>Statements</h2>
      {payouts.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Statement</th>
              <th scope="col">For</th>
              <th scope="col">Amount</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {payouts.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/app/payouts/${p.id}`}>{p.number}</Link>
                  <span className="hint"> · {day(p.prepared_at)}</span>
                </td>
                <td>{p.payee_name}</td>
                <td>{money(p.net_minor)}</td>
                <td>
                  {STATUS[p.status]}
                  {p.paid_on && <span className="hint"> on {day(p.paid_on)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">None yet.</p>
      )}
    </>
  );
}
