import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { day, money } from "../../invoices/invoice";
import { PrintButton } from "../../invoices/[id]/print-button";
import { AskApproval } from "../../approvals/ask";
import { refundPayment } from "../actions";
import { METHODS, MoneyFields, PAYMENT_STATUS, type Payment } from "../payment";

export const metadata: Metadata = { title: "Receipt · Gallery OS" };

interface Receipt extends Payment {
  supplier_name: string;
  supplier_address: string | null;
  gstin: string | null;
  buyer_address: string | null;
  invoice_total_minor: number;
  invoice_paid_minor: number;
  refunds: { id: string; amount_minor: number; method: Payment["method"]; refunded_on: string; reference: string | null; reason: string }[];
}

/** S-SAL-04 one payment: its printable receipt, and refunds. */
export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !(can("finance.payment.record") || can("finance.report.read"))) redirect("/app");
  let p: Receipt;
  try {
    p = await api(`/v1/payments/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const left = p.amount_minor - p.refunded_minor;
  const seesInvoices = can("sales.invoice.draft") || can("finance.report.read");

  return (
    <>
      <div className="no-print">
        <p className="hint">
          <Link href="/app/payments">Payments</Link> · for {seesInvoices ? <Link href={`/app/invoices/${p.invoice_id}`}>{p.invoice_number}</Link> : p.invoice_number}
        </p>
        <h1>{p.receipt_number ?? "Payment"}</h1>
        <p className="hint">
          {PAYMENT_STATUS[p.status]}
          {p.note && ` · ${p.note}`}
        </p>
        {p.receipt_number && <PrintButton />}
      </div>
      {p.receipt_number && (
        <article className="document" aria-label={`Receipt ${p.receipt_number}`}>
          <header>
            <h2>Receipt</h2>
            <dl className="facts">
              <dt>Number</dt>
              <dd>{p.receipt_number}</dd>
              <dt>Date received</dt>
              <dd>{day(p.received_on)}</dd>
              <dt>For invoice</dt>
              <dd>{p.invoice_number}</dd>
            </dl>
          </header>
          <div className="parties">
            <section aria-label="Received by">
              <h3>Received by</h3>
              <p className="lines">
                <strong>{p.supplier_name}</strong>
                {"\n"}
                {p.supplier_address}
              </p>
              {p.gstin && <p>GSTIN {p.gstin}</p>}
            </section>
            <section aria-label="Received from">
              <h3>Received from</h3>
              <p className="lines">
                <strong>{p.buyer_name}</strong>
                {"\n"}
                {p.buyer_address}
              </p>
            </section>
          </div>
          <dl className="facts totals">
            <dt>
              {METHODS[p.method]}
              {p.reference && `, ${p.reference}`}
            </dt>
            <dd>
              <strong>{money(p.amount_minor)}</strong>
            </dd>
            {p.refunds.map((r) => (
              <div key={r.id} style={{ display: "contents" }}>
                <dt>
                  Refunded {day(r.refunded_on)}, {METHODS[r.method]}
                </dt>
                <dd>−{money(r.amount_minor)}</dd>
              </div>
            ))}
            <dt>Invoice total</dt>
            <dd>{money(p.invoice_total_minor)}</dd>
            <dt>Paid so far</dt>
            <dd>{money(p.invoice_paid_minor)}</dd>
          </dl>
          {p.method === "cheque" && <p>Subject to the cheque clearing.</p>}
          <p className="signature">
            For {p.supplier_name}
            <br />
            <br />
            <br />
            Authorised signatory
          </p>
        </article>
      )}
      {left > 0 && p.receipt_number && (
        <section className="card stack no-print" aria-labelledby="refund">
          <h2 id="refund">Refund</h2>
          {can("finance.refund.approve") ? (
            <ActionForm action={refundPayment.bind(null, p.id)}>
              <p>{p.refunds_online ? "Razorpay sends this money back to the buyer the way they paid. That cannot be undone." : "Record money you have given back. This does not send any money."}</p>
              <MoneyFields max={left} method={p.method} online={p.refunds_online} />
              <div className="field">
                <label htmlFor="reason">Reason</label>
                <input id="reason" name="reason" maxLength={500} required />
              </div>
              <button type="submit" className="button-quiet">
                {p.refunds_online ? "Refund through Razorpay" : "Record refund"}
              </button>
            </ActionForm>
          ) : (
            <p>Only the owner or a director can refund a payment.</p>
          )}
          {gallery.may_request.includes("refund") && (
            <AskApproval action="refund" entityId={p.id}>
              <MoneyFields max={left} method={p.method} online={p.refunds_online} />
            </AskApproval>
          )}
        </section>
      )}
    </>
  );
}
