import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { count } from "../../../../(public)/browse";
import { ActionForm } from "../../../action-form";
import { changeContacts } from "../actions";
import { chosen, NoneChosen, type ChosenQuery } from "../chosen";
import type { Advisor } from "../contact-fields";

export const metadata: Metadata = { title: "Change several contacts · Gallery OS" };

/** S-CRM-01 bulk actions: an advisor and tags for the contacts ticked in the list. */
export default async function BulkContactsPage({ searchParams }: { searchParams: Promise<ChosenQuery> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.write")) redirect("/app");
  const [contacts, advisors] = await Promise.all([chosen(await searchParams, gallery.id), api<Advisor[]>("/v1/contacts/advisors", { tenant: gallery.id })]);

  return (
    <>
      <p className="hint">
        <Link href="/app/contacts">Contacts</Link>
      </p>
      <h1>Change {count(contacts.length, "contact", "contacts")}</h1>
      {contacts.length === 0 ? (
        <NoneChosen />
      ) : (
        <>
          <ul className="plain-list">
            {contacts.map((c) => (
              <li key={c.id}>
                {c.full_name}{" "}
                <span className="hint">
                  {c.advisor ?? "Shared"}
                  {c.tags.length > 0 && ` · ${c.tags.join(", ")}`}
                </span>
              </li>
            ))}
          </ul>
          <section className="card" aria-label="Change">
            <ActionForm action={changeContacts.bind(null, contacts.map((c) => c.id))}>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="advisor_id">Advisor</label>
                  <select id="advisor_id" name="advisor_id" defaultValue="">
                    <option value="">Leave as it is</option>
                    <option value="none">Nobody, shared by everyone</option>
                    {advisors.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="add_tags">Add tags</label>
                  <input id="add_tags" name="add_tags" placeholder="vip, pune" aria-describedby="commas" />
                </div>
                <div className="field">
                  <label htmlFor="remove_tags">Remove tags</label>
                  <input id="remove_tags" name="remove_tags" aria-describedby="commas" />
                </div>
              </div>
              <p id="commas" className="hint">
                Separate tags with commas.
              </p>
              <button type="submit">Change {count(contacts.length, "contact", "contacts")}</button>
            </ActionForm>
          </section>
        </>
      )}
    </>
  );
}
