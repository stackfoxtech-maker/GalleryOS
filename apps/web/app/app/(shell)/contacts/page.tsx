import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { when } from "../inbox/enquiry";
import { day } from "../invoices/invoice";
import { createContact } from "./actions";
import { ContactFields, TYPES, type Advisor, type Contact } from "./contact-fields";

export const metadata: Metadata = { title: "Contacts · Gallery OS" };

/** S-CRM-01 contacts. shortcut: no segments or bulk actions. */
export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; due?: string; before?: string }> }) {
  const { user, gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  const { q, type, due, before } = await searchParams;
  const query = new URLSearchParams(Object.entries({ q, type, due, before }).filter((e): e is [string, string] => Boolean(e[1])));
  const canAdd = gallery.permissions.includes("crm.contact.write");
  const tenant = { tenant: gallery.id };
  const [{ contacts, next, more }, advisors] = await Promise.all([
    api<{ contacts: (Contact & { advisor: string | null; last_touch: string })[]; next: string | null; more: boolean }>(`/v1/contacts?${query}`, tenant),
    canAdd ? api<Advisor[]>("/v1/contacts/advisors", tenant) : [],
  ]);

  return (
    <>
      <div className="page-head">
        <h1>Contacts</h1>
        {canAdd && (
          <Link href="/app/imports" className="button button-quiet">
            Import
          </Link>
        )}
      </div>
      <p className="chips">
        <Link href="/app/contacts" aria-current={due === "1" ? undefined : "page"}>
          Everyone
        </Link>
        <Link href="/app/contacts?due=1" aria-current={due === "1" ? "page" : undefined}>
          To get back to
        </Link>
      </p>
      <form className="filters" role="search">
        {due === "1" && <input type="hidden" name="due" value="1" />}
        <label htmlFor="q" className="visually-hidden">
          Search contacts
        </label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder="Name, email, phone, tag or interest" />
        <label htmlFor="type" className="visually-hidden">
          Type
        </label>
        <select id="type" name="type" defaultValue={type ?? ""}>
          <option value="">Any type</option>
          {Object.entries(TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit" className="button-quiet">
          Search
        </button>
      </form>
      {contacts.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Type</th>
              <th scope="col">Contact</th>
              <th scope="col">Advisor</th>
              <th scope="col">{due === "1" ? "Get back" : "Last touch"}</th>
            </tr>
          </thead>
          <tbody>
            {contacts.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/app/contacts/${c.id}`}>{c.full_name}</Link>
                  {c.tags.length > 0 && <span className="hint"> · {c.tags.join(", ")}</span>}
                </td>
                <td>{c.types.map((t) => TYPES[t]).join(", ")}</td>
                <td data-label="Contact: ">{[c.email, c.phone].filter(Boolean).join(" · ") || "—"}</td>
                <td data-label="Advisor: ">{c.advisor ?? <span className="hint">Shared</span>}</td>
                <td data-label={due === "1" ? "Get back: " : "Last touch: "}>
                  {due === "1" ? (
                    <>
                      {day(c.follow_up_on!)}
                      {c.follow_up_note && <span className="hint"> · {c.follow_up_note}</span>}
                    </>
                  ) : (
                    when(c.last_touch)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">{due === "1" && !q && !type ? "Nobody to get back to today." : q || type ? "No contacts match." : "No contacts yet. People who enquire are added by themselves."}</p>
      )}
      {due === "1" && more && <p className="hint">These are the 50 that waited longest. The rest move up as you finish.</p>}
      {next && (
        <p>
          <Link href={`/app/contacts?${new URLSearchParams({ ...Object.fromEntries(query), before: next })}`}>More contacts</Link>
        </p>
      )}
      {canAdd && (
        <section className="card" aria-labelledby="add-contact" style={{ marginTop: "var(--s-6)" }}>
          <h2 id="add-contact">Add a contact</h2>
          <ActionForm action={createContact}>
            <ContactFields advisors={advisors} advisorId={advisors.some((a) => a.id === user.id) ? user.id : undefined} />
            <button type="submit">Add contact</button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
