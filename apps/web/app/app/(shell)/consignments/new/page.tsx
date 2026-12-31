import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import type { Contact } from "../../contacts/contact-fields";
import { ContactPicker } from "../../contacts/contact-picker";
import { createAgreement } from "../actions";

export const metadata: Metadata = { title: "New agreement · Gallery OS" };

/** Starts an agreement: with an artist, or with a contact who owns the works. */
export default async function NewAgreementPage({ searchParams }: { searchParams: Promise<{ artist?: string; contact?: string; q?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("consignment.agreement.write")) redirect("/app");
  const { artist, contact, q = "" } = await searchParams;
  const tenant = { tenant: gallery.id };
  const contacts = gallery.permissions.includes("crm.contact.read");
  const load = async () => {
    try {
      return await Promise.all([
        api<{ id: string; name: string }[]>("/v1/artists", tenant),
        contacts && contact ? api<Contact>(`/v1/contacts/${encodeURIComponent(contact)}`, tenant) : null,
        contacts && !contact ? api<{ contacts: Contact[] }>(`/v1/contacts?${new URLSearchParams(q && { q })}`, tenant) : null,
      ]);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      throw e;
    }
  };
  const [artists, who, found] = await load();

  return (
    <>
      <p className="hint">
        <Link href="/app/consignments">Consignments</Link>
      </p>
      <h1>New agreement</h1>
      {who ? (
        <section className="card" aria-labelledby="with">
          <h2 id="with">With {who.full_name}</h2>
          <p>For works that belong to them, by any artist.</p>
          <ActionForm action={createAgreement}>
            <input type="hidden" name="contact_id" value={who.id} />
            <button type="submit">Start</button>
          </ActionForm>
        </section>
      ) : (
        <>
          <section className="card" aria-labelledby="with">
            <h2 id="with">With an artist</h2>
            {artists.length > 0 ? (
              <ActionForm action={createAgreement}>
                <div className="field">
                  <label htmlFor="artist_id">Artist</label>
                  <select id="artist_id" name="artist_id" defaultValue={artist ?? ""} required>
                    <option value="">Choose</option>
                    {artists.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="submit">Start</button>
              </ActionForm>
            ) : (
              <p>
                <Link href="/app/artists">Add an artist</Link> first.
              </p>
            )}
          </section>
          {found && (
            <>
              <h2>Or with someone who owns the works</h2>
              <ContactPicker path="/app/consignments/new" keep={{}} q={q} contacts={found.contacts} />
            </>
          )}
        </>
      )}
    </>
  );
}
