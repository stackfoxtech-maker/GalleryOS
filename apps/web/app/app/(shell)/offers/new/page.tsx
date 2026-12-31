import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import type { Contact } from "../../contacts/contact-fields";
import { ContactPicker } from "../../contacts/contact-picker";
import type { Artwork } from "../../inventory/artwork-fields";
import { money } from "../../inventory/columns";
import { makeOffer } from "../actions";
import { AmountFields } from "../offer";

export const metadata: Metadata = { title: "Add an offer · Gallery OS" };

interface Props {
  searchParams: Promise<{ artwork?: string; contact?: string; copy?: string; q?: string }>;
}

/** S-SAL-01 a new offer: first who it is from, then how much. */
export default async function NewOfferPage({ searchParams }: Props) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("sales.offer.write")) redirect("/app");
  const { artwork = "", contact = "", copy = "", q = "" } = await searchParams;
  const tenant = { tenant: gallery.id };
  const load = async () => {
    try {
      return await Promise.all([
        api<Artwork>(`/v1/artworks/${encodeURIComponent(artwork)}`, tenant),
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
        <Link href={`/app/inventory/${work.id}`}>{work.title}</Link> · {work.artist}
      </p>
      <h1>Add an offer</h1>
      {who ? (
        <section className="card" aria-labelledby="for">
          <h2 id="for">With {who.full_name}</h2>
          {copy && <p>Copy {copy.toUpperCase().replace("-", " ")}</p>}
          {!copy && work.retail_price_minor != null && <p>The work is priced at {money(work.retail_price_minor, work.currency)}.</p>}
          <p>
            <Link href={`/app/offers/new?artwork=${work.id}${copy && `&copy=${encodeURIComponent(copy)}`}`}>Choose someone else</Link>
          </p>
          <ActionForm action={makeOffer.bind(null, work.id, who.id, copy)}>
            <AmountFields by="collector" currency={work.currency} />
            <button type="submit">Add the offer</button>
          </ActionForm>
          <p className="hint">This is for your team: nothing is sent to {who.full_name}.</p>
        </section>
      ) : (
        <ContactPicker path="/app/offers/new" keep={{ artwork: work.id, ...(copy && { copy }) }} q={q} contacts={found!.contacts} />
      )}
    </>
  );
}
