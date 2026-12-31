import type { Metadata } from "next";
import { QuickDocumentView } from "../../../app/(shell)/catalogue/quick/document";
import type { QuickDocument } from "../../../app/(shell)/catalogue/quick/quick";
import { PrintButton } from "../../../app/(shell)/invoices/[id]/print-button";
import { day } from "../../../app/(shell)/invoices/invoice";

export const metadata: Metadata = { title: "A document for you", robots: { index: false }, referrer: "no-referrer" };

/** S-CAT-04, the other side: a price list or tear sheet by the private link from the email, without an account. */
export default async function SharedPage({ params }: { params: Promise<{ id: string; seal: string }> }) {
  const { id, seal } = await params;
  const res = await fetch(`${process.env.API_URL}/v1/public/documents/${encodeURIComponent(id)}/${encodeURIComponent(seal)}`, { cache: "no-store" });
  if (!res.ok && res.status !== 404 && res.status !== 400) throw new Error(`document: API returned ${res.status}`);
  const d = res.ok ? ((await res.json()) as { title: string; until: string; document: QuickDocument } | { gallery: string; document: null }) : { gallery: null, document: null };
  if (!d.document) {
    return (
      <main className="narrow">
        <h1>This link no longer works</h1>
        <p>{d.gallery ?? "The gallery"} took the document back, or its time is over. Ask them for a new one.</p>
      </main>
    );
  }
  return (
    <main className="signing">
      <div className="no-print">
        <h1>
          {d.title}, from {d.document.gallery.name}
        </h1>
        <p>The link works until {day(d.until)}. Save a copy to keep it longer.</p>
        <p>
          <PrintButton />
        </p>
      </div>
      <QuickDocumentView document={d.document} />
    </main>
  );
}
