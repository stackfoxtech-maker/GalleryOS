import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import type { Contact } from "../../contacts/contact-fields";
import type { Artwork } from "../../inventory/artwork-fields";
import { joinWaitlist, placeHold } from "../actions";
import { dayFromNow, type Hold, type Waiting } from "../hold-table";

export const metadata: Metadata = { title: "Hold a work · Gallery OS" };

interface Props {
  searchParams: Promise<{ artwork?: string; contact?: string; q?: string }>;
}

/** S-SAL-01 place a hold, or join the waitlist when the work is taken: first who it is for, then until when. */
export default async function NewHoldPage({ searchParams }: Props) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("sales.hold.write")) redirect("/app");
  const { artwork = "", contact = "", q = "" } = await searchParams;
  const tenant = { tenant: gallery.id };
  const load = async () => {
    try {
      return await Promise.all([
        api<Artwork>(`/v1/artworks/${encodeURIComponent(artwork)}`, tenant),
        api<{ holds: Hold[]; waitlist: Waiting[] }>(`/v1/holds?artwork_id=${encodeURIComponent(artwork)}`, tenant),
        contact ? api<Contact>(`/v1/contacts/${encodeURIComponent(contact)}`, tenant) : null,
        contact ? null : api<{ contacts: Contact[] }>(`/v1/contacts?${new URLSearchParams(q && { q })}`, tenant),
      ]);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      throw e;
    }
  };
  const [work, held, who, found] = await load();
  const free = work.status === "available";
  const first = held.waitlist[0];

  return (
    <>
      <p className="hint">
        <Link href={`/app/inventory/${work.id}`}>{work.title}</Link> · {work.artist}
      </p>
      <h1>{free ? "Hold this work" : "Add to the waitlist"}</h1>
      {who ? (
        <section className="card" aria-labelledby="for">
          <h2 id="for">For {who.full_name}</h2>
          <p>
            <Link href={`/app/holds/new?artwork=${work.id}`}>Choose someone else</Link>
          </p>
          {free ? (
            <ActionForm action={placeHold.bind(null, work.id, who.id)}>
              <div className="field">
                <label htmlFor="until">Hold until the end of</label>
                <input id="until" name="until" type="date" min={dayFromNow(0)} max={dayFromNow(90)} defaultValue={dayFromNow(3)} required />
              </div>
              <div className="field">
                <label htmlFor="note">Note (optional, for your team)</label>
                <textarea id="note" name="note" rows={3} maxLength={1000} />
              </div>
              {first && first.contact?.id !== who.id && (
                <div className="choices field">
                  <label>
                    <input type="checkbox" name="skip_waitlist" value="yes" />
                    Skip the waitlist: {first.contact?.name ?? "another advisor's collector"} is first
                  </label>
                </div>
              )}
              <button type="submit">Place the hold</button>
            </ActionForm>
          ) : (
            <ActionForm action={joinWaitlist.bind(null, work.id, who.id)}>
              <p>This work is taken for now. They join the end of the waitlist, and you hear when the hold runs out.</p>
              <button type="submit">Add to the waitlist</button>
            </ActionForm>
          )}
        </section>
      ) : (
        <section className="card" aria-labelledby="who">
          <h2 id="who">Who is it for?</h2>
          <form className="filters" role="search">
            <input type="hidden" name="artwork" value={work.id} />
            <label htmlFor="q" className="visually-hidden">
              Search contacts
            </label>
            <input id="q" name="q" type="search" defaultValue={q} placeholder="Name, email or phone" />
            <button type="submit" className="button-quiet">
              Search
            </button>
          </form>
          {found!.contacts.length > 0 ? (
            <ul>
              {found!.contacts.map((c) => (
                <li key={c.id}>
                  <Link href={`/app/holds/new?artwork=${work.id}&contact=${c.id}`}>{c.full_name}</Link>{" "}
                  <span className="hint">{[c.email, c.phone].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {q ? "Nobody matches." : "No contacts yet."} <Link href="/app/contacts">Add a contact</Link> first.
            </p>
          )}
        </section>
      )}
    </>
  );
}
