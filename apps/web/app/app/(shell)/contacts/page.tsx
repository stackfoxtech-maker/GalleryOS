import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { when } from "../inbox/enquiry";
import { createContact } from "./actions";
import { ContactFields, TYPES, type Advisor, type Contact } from "./contact-fields";

export const metadata: Metadata = { title: "Contacts · Gallery OS" };

/** S-CRM-01 contacts. shortcut: no segments, bulk actions or export; export needs the approvals inbox. */
export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; before?: string }> }) {
  const { user, gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  const { q, type, before } = await searchParams;
  const query = new URLSearchParams(Object.entries({ q, type, before }).filter((e): e is [string, string] => Boolean(e[1])));
  const canAdd = gallery.permissions.includes("crm.contact.write");
  const tenant = { tenant: gallery.id };
  const [{ contacts, next }, advisors] = await Promise.all([
    api<{ contacts: (Contact & { advisor: string | null; last_touch: string })[]; next: string | null }>(`/v1/contacts?${query}`, tenant),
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
      <form className="filters" role="search">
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
              <th scope="col">Last touch</th>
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
                <td>{[c.email, c.phone].filter(Boolean).join(" · ") || "—"}</td>
                <td>{c.advisor ?? <span className="hint">Shared</span>}</td>
                <td>{when(c.last_touch)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">{q || type ? "No contacts match." : "No contacts yet. People who enquire are added by themselves."}</p>
      )}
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
