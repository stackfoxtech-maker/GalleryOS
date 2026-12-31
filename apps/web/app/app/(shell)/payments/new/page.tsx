import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { money } from "../../invoices/invoice";
import { recordPayment } from "../actions";
import { MoneyFields, type Due } from "../payment";

export const metadata: Metadata = { title: "Record a payment · Gallery OS" };

/** S-SAL-04 add payment. */
export default async function NewPaymentPage({ searchParams }: { searchParams: Promise<{ invoice?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("finance.payment.record")) redirect("/app");
  let due: Due | undefined;
  try {
    due = (await api<{ invoices: Due[] }>(`/v1/payments/due?invoice_id=${encodeURIComponent((await searchParams).invoice ?? "")}`, { tenant: gallery.id })).invoices[0];
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) notFound();
    throw e;
  }
  if (!due || !["issued", "part_paid"].includes(due.status)) {
    return (
      <>
        <h1>Nothing is owed on this invoice</h1>
        <p>
          <Link href="/app/payments">See all payments</Link>
        </p>
      </>
    );
  }
  return (
    <>
      <p className="hint">
        <Link href="/app/payments">Payments</Link>
      </p>
      <h1>Record a payment</h1>
      <section className="card stack">
        <p>
          {due.number}, {due.buyer_name}: {money(due.total_minor - due.paid_minor)} of {money(due.total_minor)} is owed.
        </p>
        <ActionForm action={recordPayment.bind(null, due.id)}>
          <MoneyFields max={due.total_minor - due.paid_minor} />
          <div className="field">
            <label htmlFor="note">Note (optional, for your team)</label>
            <textarea id="note" name="note" rows={2} maxLength={500} />
          </div>
          <p className="hint">Record money only once it has arrived. The law limits cash from one buyer to under ₹2,00,000 a day, and for one invoice.</p>
          <button type="submit">Record payment</button>
        </ActionForm>
      </section>
    </>
  );
}
