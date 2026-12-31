import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Document } from "../../../app/(shell)/invoices/[id]/document";
import { PrintButton } from "../../../app/(shell)/invoices/[id]/print-button";
import { day, KIND_LABELS, money, type Invoice } from "../../../app/(shell)/invoices/invoice";

export const metadata: Metadata = { title: "A document for you", robots: { index: false }, referrer: "no-referrer" };

type Shared = { gallery: string; document: null } | { gallery: string; until: string; paid_minor: number | null; pay_url: string | null; document: Invoice };

/** S-SAL-02 "send": an issued document by the private link from the email, without an account. */
export default async function SharedInvoicePage({ params }: { params: Promise<{ id: string; seal: string }> }) {
  const { id, seal } = await params;
  const res = await fetch(`${process.env.API_URL}/v1/public/invoices/${encodeURIComponent(id)}/${encodeURIComponent(seal)}`, { cache: "no-store" });
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) throw new Error(`invoice: API returned ${res.status}`);
  const d = (await res.json()) as Shared;
  if (!d.document) {
    return (
      <main className="narrow">
        <h1>This link no longer works</h1>
        <p>Its time is over. Ask {d.gallery} for a new one.</p>
      </main>
    );
  }
  const i = d.document;
  const owed = i.kind === "tax_invoice" && i.status !== "cancelled" ? i.total_minor - (d.paid_minor ?? 0) : 0;
  return (
    <main className="signing">
      <div className="no-print">
        <h1>
          {KIND_LABELS[i.kind]} {i.number}, from {d.gallery}
        </h1>
        {i.status === "cancelled" && <p className="banner banner-warn">This invoice was cancelled with a credit note. Nothing is to be paid on it.</p>}
        {i.kind === "tax_invoice" && i.status !== "cancelled" && <p>{owed > 0 ? (d.paid_minor ? `${money(d.paid_minor)} paid, ${money(owed)} still to pay.` : `${money(owed)} to pay.`) : "Paid in full. Thank you."}</p>}
        <p>The link works until {day(d.until)}. Save a copy to keep it longer.</p>
        <p className="row-actions">
          {owed > 0 && d.pay_url && (
            <a href={d.pay_url} className="button" rel="noreferrer">
              Pay online
            </a>
          )}
          <PrintButton />
        </p>
      </div>
      <Document invoice={i} />
    </main>
  );
}
