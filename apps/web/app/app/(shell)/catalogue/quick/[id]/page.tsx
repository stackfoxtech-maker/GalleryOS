import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import { PrintButton } from "../../../invoices/[id]/print-button";
import { day } from "../../../invoices/invoice";
import { withdraw } from "../actions";
import { QuickDocumentView } from "../document";
import type { QuickDocument } from "../quick";

export const metadata: Metadata = { title: "Document · Gallery OS" };

interface Saved {
  id: string;
  title: string;
  contact_id: string | null;
  contact: string | null;
  sent_to: string | null;
  link_until: string | null;
  link: string | null;
  withdrawn_at: string | null;
  lapsed: boolean;
  created_at: string;
  by: string;
  document: QuickDocument;
}

/** A saved document: it never changes. A new price means a new document. */
export default async function SavedPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("catalogue.publication.write")) redirect("/app");
  let p: Saved;
  try {
    p = await api<Saved>(`/v1/publications/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  return (
    <>
      <div className="no-print">
        <p className="hint">
          <Link href="/app/catalogue/quick">Price lists and tear sheets</Link>
        </p>
        <h1>{p.title}</h1>
        <p className="hint">
          Made on {day(p.created_at)} by {p.by}
          {p.contact_id && gallery.permissions.includes("crm.contact.read") && (
            <>
              {" "}
              for <Link href={`/app/contacts/${p.contact_id}`}>{p.contact}</Link>
            </>
          )}
          . It stays as it is, also when a price changes.
        </p>
        <p>
          <PrintButton />
        </p>
        {p.sent_to && (
          <section className="card stack" aria-labelledby="link">
            <h2 id="link">Link</h2>
            {p.withdrawn_at ? (
              <p>You withdrew the link on {day(p.withdrawn_at)}. It no longer opens the document.</p>
            ) : p.lapsed ? (
              <p>The link for {p.sent_to} has ended.</p>
            ) : (
              <>
                <p className="wrap">
                  Emailed to {p.sent_to}. It works until {day(p.link_until!)}: <a href={p.link!}>{p.link}</a>
                </p>
                <ActionForm action={withdraw.bind(null, p.id)}>
                  <button type="submit" className="button-quiet">
                    Withdraw the link
                  </button>
                </ActionForm>
              </>
            )}
          </section>
        )}
      </div>
      <QuickDocumentView document={p.document} />
    </>
  );
}
