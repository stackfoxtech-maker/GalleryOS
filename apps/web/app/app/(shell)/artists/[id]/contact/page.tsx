import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import type { Contact } from "../../../contacts/contact-fields";
import { ContactPicker } from "../../../contacts/contact-picker";
import { setArtistContact } from "../../../inventory/actions";
import type { Artist } from "../../artist";

export const metadata: Metadata = { title: "Contact of an artist · Gallery OS" };

/** S-ART-02: who to write to about an artist: themselves, or their estate. */
export default async function ArtistContactPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ contact?: string; q?: string }> }) {
  const [{ id }, { contact = "", q = "" }] = await Promise.all([params, searchParams]);
  const { gallery } = await getContext();
  if (!gallery || !["inventory.work.write", "crm.contact.read"].every((key) => gallery.permissions.includes(key))) redirect("/app");
  const tenant = { tenant: gallery.id };
  const load = async () => {
    try {
      return await Promise.all([
        api<Artist>(`/v1/artists/${encodeURIComponent(id)}`, tenant),
        contact ? api<Contact>(`/v1/contacts/${encodeURIComponent(contact)}`, tenant) : null,
        contact ? null : api<{ contacts: Contact[] }>(`/v1/contacts?${new URLSearchParams(q && { q })}`, tenant),
      ]);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      throw e;
    }
  };
  const [artist, who, found] = await load();
  const path = `/app/artists/${artist.id}/contact`;

  return (
    <>
      <p className="hint">
        <Link href={`/app/artists/${artist.id}`}>{artist.name}</Link>
      </p>
      <h1>Contact for {artist.name}</h1>
      {who ? (
        <section className="card" aria-labelledby="chosen">
          <h2 id="chosen">{who.full_name}</h2>
          <p>
            <Link href={path}>Choose someone else</Link>
          </p>
          <ActionForm action={setArtistContact.bind(null, artist.id, who.id)}>
            <div className="choices field">
              <label>
                <input type="checkbox" name="estate" value="yes" defaultChecked={artist.estate} /> This is the estate or a relative, not the artist
              </label>
            </div>
            <button type="submit">Save</button>
          </ActionForm>
        </section>
      ) : (
        <>
          <ContactPicker path={path} keep={{}} q={q} contacts={found!.contacts} />
          {artist.contact && (
            <ActionForm action={setArtistContact.bind(null, artist.id, null)}>
              <button type="submit" className="button-quiet">
                Remove the contact
              </button>
            </ActionForm>
          )}
        </>
      )}
    </>
  );
}
