import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import type { Contact } from "../../contacts/contact-fields";
import { ContactPicker } from "../../contacts/contact-picker";
import type { Artwork } from "../../inventory/artwork-fields";
import { createInvoice } from "../actions";

export const metadata: Metadata = { title: "New document · Gallery OS" };

/** Starts a quote, proforma or invoice: first the buyer, then the kind; the editor does the rest. */
export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ artwork?: string; contact?: string; copy?: string; q?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("sales.invoice.draft")) redirect("/app");
  const { artwork, contact, copy, q = "" } = await searchParams;
  const tenant = { tenant: gallery.id };
  const load = async () => {
    try {
      return await Promise.all([
        artwork ? api<Artwork>(`/v1/artworks/${encodeURIComponent(artwork)}`, tenant) : null,
        contact ? api<Contact>(`/v1/contacts/${encodeURIComponent(contact)}`, tenant) : null,
        contact ? null : api<{ contacts: Contact[] }>(`/v1/contacts?${new URLSearchParams(q && { q })}`, tenant),
      ]);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      throw e;
    }
  };
  const [work, who, found] = await load();

  return (
    <>
      <p className="hint">
        <Link href="/app/invoices">Invoices</Link>
        {work && (
          <>
            {" "}
            · <Link href={`/app/inventory/${work.id}`}>{work.title}</Link>
          </>
        )}
      </p>
      <h1>New document</h1>
      {who ? (
        <section className="card" aria-labelledby="for">
          <h2 id="for">For {who.full_name}</h2>
          {copy && <p>Copy {copy.toUpperCase().replace("-", " ")}</p>}
          <ActionForm action={createInvoice.bind(null, who.id, work?.id ?? null, copy ?? null)}>
            <fieldset className="field">
              <legend>What do you need?</legend>
              <div className="choices">
                <label>
                  <input type="radio" name="kind" value="tax_invoice" defaultChecked /> Invoice, to sell now
                </label>
                <label>
                  <input type="radio" name="kind" value="quote" /> Quote
                </label>
                <label>
                  <input type="radio" name="kind" value="proforma" /> Proforma invoice, to ask for payment first
                </label>
              </div>
            </fieldset>
            <button type="submit">Start</button>
          </ActionForm>
        </section>
      ) : (
        <ContactPicker path="/app/invoices/new" keep={work ? { artwork: work.id, ...(copy && { copy }) } : {}} q={q} contacts={found!.contacts} />
      )}
    </>
  );
}
