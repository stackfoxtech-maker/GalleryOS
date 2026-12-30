import Link from "next/link";
import type { Contact } from "./contact-fields";

/** Step one of a form that is about someone: search contacts and pick one, by links, back to `path` with `keep` kept. */
export function ContactPicker({ path, keep, q, contacts }: { path: string; keep: Record<string, string>; q: string; contacts: Contact[] }) {
  return (
    <section className="card" aria-labelledby="who">
      <h2 id="who">Who is it for?</h2>
      <form className="filters" role="search">
        {Object.entries(keep).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <label htmlFor="q" className="visually-hidden">
          Search contacts
        </label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder="Name, email or phone" />
        <button type="submit" className="button-quiet">
          Search
        </button>
      </form>
      {contacts.length > 0 ? (
        <ul>
          {contacts.map((c) => (
            <li key={c.id}>
              <Link href={`${path}?${new URLSearchParams({ ...keep, contact: c.id })}`}>{c.full_name}</Link>{" "}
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
  );
}
