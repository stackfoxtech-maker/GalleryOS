import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { AskApproval } from "../../approvals/ask";
import { creditInvoice, duplicateInvoice } from "../actions";
import { day, KIND_LABELS, money, STATUS_LABELS, type Draft, type Invoice } from "../invoice";
import { Document } from "./document";
import { Editor } from "./editor";
import { PaymentLink } from "./payment-link";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Invoice · Gallery OS" };

/** S-SAL-03: a draft opens in the editor; an issued document shows as it prints. */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !(can("sales.invoice.draft") || can("finance.report.read"))) redirect("/app");
  let invoice: Invoice | Draft;
  try {
    invoice = await api(`/v1/invoices/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const kind = KIND_LABELS[invoice.kind];
  const payments = invoice.payments ?? [];
  const paid = payments.reduce((n, p) => n + p.amount_minor - p.refunded_minor, 0);

  return (
    <>
      <div className="no-print">
        <p className="hint">
          <Link href="/app/invoices">Invoices</Link> · for <Link href={`/app/contacts/${invoice.contact_id}`}>{invoice.contact}</Link>
        </p>
        <h1>{invoice.number ?? `${kind} draft`}</h1>
        <p className="hint">
          {kind} · {STATUS_LABELS[invoice.status]}
          {invoice.reference_id && (
            <>
              {" "}
              · for <Link href={`/app/invoices/${invoice.reference_id}`}>{invoice.reference_number}</Link>
            </>
          )}
          {invoice.credit_note_id && (
            <>
              {" "}
              · see <Link href={`/app/invoices/${invoice.credit_note_id}`}>{invoice.credit_note_number}</Link>
            </>
          )}
        </p>
        {invoice.flags.some((f) => f.code === "resale_share_review" && f.status === "open") && (
          <p className="banner banner-warn">
            This is a resale of an original work. The artist or their heirs may be due a share of the price (Copyright Act s.53A): check with your counsel.
          </p>
        )}
      </div>
      {invoice.status === "draft" ? (
        <Editor draft={invoice as Draft} canDraft={can("sales.invoice.draft")} canIssue={can("sales.invoice.issue")} mayAsk={gallery.may_request.includes("discount")} />
      ) : (
        <>
          <p className="no-print">
            <PrintButton />
          </p>
          <Document invoice={invoice} />
          <div className="no-print">
            {invoice.kind === "tax_invoice" && (
              <section className="card stack" aria-labelledby="payments">
                <h2 id="payments">Payments</h2>
                <p>
                  {invoice.status === "cancelled"
                    ? paid > 0
                      ? `${money(paid)} has to go back to the buyer.`
                      : "Nothing is owed."
                    : `${money(paid)} paid, ${money(invoice.total_minor - paid)} owed.`}
                </p>
                {payments.length > 0 && (
                  <ul>
                    {payments.map((p) => (
                      <li key={p.id}>
                        {can("finance.payment.record") || can("finance.report.read") ? <Link href={`/app/payments/${p.id}`}>{p.receipt_number}</Link> : p.receipt_number}:{" "}
                        {money(p.amount_minor)} on {day(p.received_on)}
                        {p.refunded_minor > 0 && `, ${money(p.refunded_minor)} refunded`}
                      </li>
                    ))}
                  </ul>
                )}
                {can("finance.payment.record") && ["issued", "part_paid"].includes(invoice.status) && (
                  <p>
                    <Link href={`/app/payments/new?invoice=${invoice.id}`} className="button">
                      Record a payment
                    </Link>
                  </p>
                )}
              </section>
            )}
            {can("finance.payment.record") && invoice.kind === "tax_invoice" && <PaymentLink tenant={gallery.id} invoiceId={invoice.id} owed={["issued", "part_paid"].includes(invoice.status) ? invoice.total_minor - paid : 0} />}
            {can("sales.invoice.draft") && invoice.kind !== "credit_note" && (
              <section className="card stack" aria-labelledby="copy">
                <h2 id="copy">Copy to a new draft</h2>
                <ActionForm action={duplicateInvoice.bind(null, invoice.id)} className="inline">
                  <label htmlFor="kind" className="visually-hidden">
                    Kind of document
                  </label>
                  <select id="kind" name="kind" defaultValue="tax_invoice">
                    <option value="tax_invoice">Invoice</option>
                    <option value="proforma">Proforma invoice</option>
                    <option value="quote">Quote</option>
                  </select>
                  <button type="submit" className="button-quiet">
                    Copy
                  </button>
                </ActionForm>
              </section>
            )}
            {can("sales.creditnote.issue") && invoice.kind === "tax_invoice" && invoice.status !== "cancelled" && (
              <section className="card stack" aria-labelledby="credit">
                <h2 id="credit">Cancel with a credit note</h2>
                <p>Credits the whole invoice and puts its works back on sale. This cannot be undone.{paid > 0 && ` ${money(paid)} then has to go back to the buyer.`}</p>
                <ActionForm action={creditInvoice.bind(null, invoice.id)}>
                  <div className="field">
                    <label htmlFor="reason">Reason, printed on the credit note</label>
                    <input id="reason" name="reason" maxLength={500} required />
                  </div>
                  <button type="submit" className="button-quiet">
                    Issue credit note
                  </button>
                </ActionForm>
              </section>
            )}
            {gallery.may_request.includes("credit_note") && invoice.kind === "tax_invoice" && invoice.status !== "cancelled" && (
              <section className="card stack" aria-labelledby="credit">
                <h2 id="credit">Cancel with a credit note</h2>
                <p>The owner has to approve this. It credits the whole invoice and puts its works back on sale.</p>
                <AskApproval action="credit_note" entityId={invoice.id} />
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}
