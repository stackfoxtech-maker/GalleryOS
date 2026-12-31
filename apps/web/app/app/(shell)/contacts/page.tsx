import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { address, count, kept, without, type Query } from "../../../(public)/browse";
import { ActionForm } from "../../action-form";
import { when } from "../inbox/enquiry";
import { Ticked } from "../inventory/ticked";
import { day } from "../invoices/invoice";
import { SaveViews, viewLinks, type View } from "../saved-views";
import { createContact } from "./actions";
import { ContactFields, newsOf, TYPES, type Advisor, type Listed } from "./contact-fields";

export const metadata: Metadata = { title: "Contacts · Gallery OS" };

const FILTERS = ["q", "type", "tag", "interest", "budget", "advisor", "quiet", "news", "due"] as const;
const QUIET = { "30": "Not for a month", "90": "Not for 3 months", "180": "Not for 6 months", "365": "Not for a year" };
const NEWS = { email: "Agreed to news by email", whatsapp: "Agreed to news by WhatsApp", none: "No news" };
const HERE = "/app/contacts";

/** S-CRM-01 contacts and segments. What is chosen is in the address, so a segment is an address with a name. */
export default async function ContactsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { user, gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  const query = await searchParams;
  const applied = kept(query, FILTERS);
  const now = new URLSearchParams(applied).toString();
  const due = applied.due === "1";
  const page = Math.max(1, Math.trunc(Number(query.page)) || 1);
  const canAdd = gallery.permissions.includes("crm.contact.write");
  const canExport = gallery.permissions.includes("crm.contact.export") || gallery.may_request.includes("contact_export");
  const tenant = { tenant: gallery.id };
  const [{ contacts, total, more }, advisors, words, segments] = await Promise.all([
    api<{ contacts: Listed[]; total: number; more: boolean }>(address("/v1/contacts", { ...applied, page: String(page) }), tenant),
    api<Advisor[]>("/v1/contacts/advisors", tenant),
    api<{ tags: string[]; interests: string[]; budgets: string[] }>("/v1/contacts/words", tenant),
    api<View[]>("/v1/saved-views?page=contacts", tenant),
  ]);
  const same = (words: string[]) => words.map((w): [string, string] => [w, w]);
  const select = (name: (typeof FILTERS)[number], label: string, any: string, options: [string, string][]) => (
    <div className="field">
      <label htmlFor={`f-${name}`}>{label}</label>
      <select id={`f-${name}`} name={name} defaultValue={applied[name] ?? ""}>
        <option value="">{any}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      <div className="page-head">
        <h1>Contacts</h1>
        <p className="row-actions">
          {canAdd && (
            <Link href="/app/imports" className="button button-quiet">
              Import
            </Link>
          )}
          {canExport && (
            <Link href="/app/settings/data" className="button button-quiet">
              Export
            </Link>
          )}
        </p>
      </div>
      <nav aria-label="Segments">
        <ul className="chips">
          <li>
            <Link href={HERE} aria-current={now ? undefined : "page"}>
              Everyone
            </Link>
          </li>
          <li>
            <Link href={`${HERE}?due=1`} aria-current={now === "due=1" ? "page" : undefined}>
              To get back to
            </Link>
          </li>
          {viewLinks("contacts", segments, now)}
        </ul>
      </nav>
      <form className="card" role="search" action={HERE} key={now}>
        {due && <input type="hidden" name="due" value="1" />}
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" type="search" defaultValue={applied.q} maxLength={100} placeholder="Name, email, phone, tag or interest" />
        </div>
        <details className="field" open={Object.keys(without(without(applied, "q"), "due")).length > 0}>
          <summary>Filters</summary>
          <div className="grid-3">
            {select("type", "Type", "Any type", Object.entries(TYPES))}
            {select("tag", "Tag", "Any tag", same(words.tags))}
            {select("interest", "Interest", "Any interest", same(words.interests))}
            {select("budget", "Budget", "Any budget", same(words.budgets))}
            {select("advisor", "Advisor", "Anyone", [["none", "Nobody, shared"], ...advisors.map((a): [string, string] => [a.id, a.name])])}
            {select("quiet", "In touch", "At any time", Object.entries(QUIET))}
            {select("news", "News", "Either", Object.entries(NEWS))}
          </div>
        </details>
        <button type="submit">Show</button>
      </form>
      <p className="row-actions">
        <span role="status">{count(total, "contact", "contacts")}</span>
        {now && <Link href={HERE}>Clear all</Link>}
      </p>
      {contacts.length > 0 ? (
        <form action={canAdd ? `${HERE}/bulk` : `${HERE}/news`} key={`${now}&page=${page}`}>
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col">Contact</th>
                <th scope="col">Advisor</th>
                <th scope="col">News</th>
                <th scope="col">{due ? "Get back" : "Last touch"}</th>
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="pick">
                      <input type="checkbox" name="id" value={c.id} aria-label={`Choose ${c.full_name}`} />
                      <span>
                        <Link href={`${HERE}/${c.id}`}>{c.full_name}</Link>
                        {c.tags.length > 0 && <span className="hint"> · {c.tags.join(", ")}</span>}
                      </span>
                    </div>
                  </td>
                  <td>{c.types.map((t) => TYPES[t]).join(", ")}</td>
                  <td data-label="Contact: ">{[c.email, c.phone].filter(Boolean).join(" · ") || "—"}</td>
                  <td data-label="Advisor: ">{c.advisor ?? <span className="hint">Shared</span>}</td>
                  <td data-label="News: ">{newsOf(c) ?? <span className="hint">No</span>}</td>
                  <td data-label={due ? "Get back: " : "Last touch: "}>
                    {due ? (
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
          <div className="tick-bar">
            <Ticked what="contact" />
            <p className="row-actions" role="group" aria-label="With the ticked contacts">
              {canAdd && (
                <button type="submit" formAction={`${HERE}/bulk`} className="button-quiet">
                  Advisor and tags
                </button>
              )}
              <button type="submit" formAction={`${HERE}/news`} className="button-quiet">
                Send news
              </button>
            </p>
          </div>
        </form>
      ) : (
        <p className="hint">{now === "due=1" ? "Nobody to get back to today." : now ? "No contacts match." : "No contacts yet. People who enquire are added by themselves."}</p>
      )}
      {(page > 1 || more) && (
        <p className="row-actions">
          {page > 1 && <Link href={address(HERE, { ...applied, page: String(page - 1) })}>Earlier</Link>}
          <span>Page {page}</span>
          {more && <Link href={address(HERE, { ...applied, page: String(page + 1) })}>More contacts</Link>}
        </p>
      )}
      <SaveViews page="contacts" views={segments} now={now} title="Segments" example="Pune collectors, prints" hint="Keeps the search and the filters, so people join and leave the segment as they change." />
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
