import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import { mergeContacts } from "../../actions";
import type { Advisor, Contact } from "../../contact-fields";

export const metadata: Metadata = { title: "Merge contacts · Gallery OS" };

const FIELDS = [
  ["full_name", "Name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["budget_band", "Budget"],
  ["advisor_id", "Advisor"],
] as const;

/** S-CRM-01 merge with field-by-field choice. */
export default async function MergePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ with?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.merge")) redirect("/app");
  const [{ id }, { with: from = "" }] = await Promise.all([params, searchParams]);
  const tenant = { tenant: gallery.id };
  const load = async () => {
    try {
      return await Promise.all([
        api<Contact>(`/v1/contacts/${encodeURIComponent(id)}`, tenant),
        api<Contact>(`/v1/contacts/${encodeURIComponent(from)}`, tenant),
        api<Advisor[]>("/v1/contacts/advisors", tenant),
      ]);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      throw e;
    }
  };
  const [kept, other, advisors] = await load();
  const show = (c: Contact, name: (typeof FIELDS)[number][0]) =>
    name === "advisor_id" ? (c.advisor_id ? (advisors.find((a) => a.id === c.advisor_id)?.name ?? "Someone who has left") : "Nobody") : (c[name] ?? "Empty");
  const differing = FIELDS.filter(([name]) => kept[name] !== other[name]);

  return (
    <>
      <p className="hint">
        <Link href={`/app/contacts/${kept.id}`}>Back to {kept.full_name}</Link>
      </p>
      <h1>Merge two contacts</h1>
      <p>
        Everything about both people ends up on one contact: enquiries, notes, holds and consent. Types, tags and interests are joined. This cannot be
        undone.
      </p>
      <ActionForm action={mergeContacts.bind(null, kept.id, other.id)} className="card">
        {differing.length === 0 && <p>Their details are the same.</p>}
        {differing.map(([name, label]) => (
          <fieldset className="field" key={name}>
            <legend>{label}</legend>
            <div className="choices">
              {([["kept", kept], ["other", other]] as const).map(([side, c]) => (
                <label key={side}>
                  {/* An empty field gives way to a filled one. */}
                  <input type="radio" name={name} value={side} defaultChecked={(side === "kept") === Boolean(kept[name] || !other[name])} /> {show(c, name)}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <button type="submit">Merge</button>
      </ActionForm>
    </>
  );
}
