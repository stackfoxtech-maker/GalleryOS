import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import type { Contact } from "../../contacts/contact-fields";
import { ContactPicker } from "../../contacts/contact-picker";
import { day } from "../../invoices/invoice";
import { make } from "./actions";
import { QuickDocumentView } from "./document";
import { CURRENCIES, KINDS, quickBody, type QuickDocument, type QuickQuery } from "./quick";

export const metadata: Metadata = { title: "Price lists and tear sheets · Gallery OS" };

interface Preview {
  document: QuickDocument;
  sha256: string;
  warnings: string[];
  problems: string[];
}
interface Made {
  id: string;
  kind: string;
  title: string;
  created_at: string;
  sent: boolean;
  withdrawn_at: string | null;
  lapsed: boolean;
  contact: string | null;
  by: string;
}

/** S-CAT-04: choose works, set the options, look, then save as a PDF or send a link. */
export default async function QuickPage({ searchParams }: { searchParams: Promise<QuickQuery> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !can("catalogue.publication.write")) redirect("/app");
  const tenant = { tenant: gallery.id };
  const query = await searchParams;
  const ids = [query.id ?? []].flat();

  if (!ids.length && !query.show) {
    const made = await api<Made[]>("/v1/publications", tenant);
    return (
      <>
        <h1>Price lists and tear sheets</h1>
        <p>
          Tick works in the <Link href="/app/inventory">inventory</Link>, or open a <Link href="/app/shows">show</Link>, to make a price list, tear sheets or a checklist. A certificate of authenticity starts at the work.
        </p>
        {made.length > 0 && (
          <table>
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">For</th>
                <th scope="col">Made</th>
              </tr>
            </thead>
            <tbody>
              {made.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link href={`/app/catalogue/quick/${p.id}`}>{p.title}</Link>
                    <br />
                    <span className="hint">{KINDS[p.kind]}</span>
                  </td>
                  <td data-label="For: ">
                    {p.contact ?? "Nobody named"}
                    {p.sent && <span className="hint"> · {p.withdrawn_at ? "Link withdrawn" : p.lapsed ? "Link has ended" : "Link sent"}</span>}
                  </td>
                  <td data-label="Made: ">
                    {day(p.created_at)} <span className="hint">{p.by}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </>
    );
  }

  const { body, error } = quickBody(query);
  const kind = body.kind as string;
  let preview: Preview | null = null;
  let refused = error;
  if (!error) {
    try {
      preview = await api<Preview>("/v1/publications/quick/preview", { ...tenant, method: "POST", body });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status >= 500) throw e;
      refused = e.status === 400 ? e.message : [e.problem?.title, e.problem?.detail].filter(Boolean).join(". ");
    }
  }
  const readsContacts = can("crm.contact.read");
  const contact = readsContacts && query.contact ? await api<Contact>(`/v1/contacts/${encodeURIComponent(query.contact)}`, tenant).catch((e) => (e instanceof ApiError && e.status < 500 ? null : Promise.reject(e))) : null;
  const keep = Object.entries(query).flatMap(([name, value]) => (name === "contact" || name === "q" ? [] : [value ?? []].flat().map((v): [string, string] => [name, v])));
  const contacts = readsContacts && !contact ? (await api<{ contacts: Contact[] }>(`/v1/contacts?${new URLSearchParams(query.q ? { q: query.q } : {})}`, tenant)).contacts.slice(0, 10) : [];
  const priced = can("inventory.price.read") && kind !== "certificate";

  return (
    <>
      <div className="no-print">
        <p className="hint">
          <Link href="/app/catalogue/quick">Price lists and tear sheets</Link>
        </p>
        <h1>Make a document</h1>
        <section className="card" aria-label="Options">
          <form>
            {ids.map((id) => (
              <input key={id} type="hidden" name="id" value={id} />
            ))}
            {query.show && <input type="hidden" name="show" value={query.show} />}
            {contact && <input type="hidden" name="contact" value={contact.id} />}
            <div className="grid-3">
              <div className="field">
                <label htmlFor="kind">Kind</label>
                <select id="kind" name="kind" defaultValue={kind}>
                  {Object.entries(KINDS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="title">Title (optional)</label>
                <input id="title" name="title" defaultValue={query.title} maxLength={200} />
              </div>
              {ids.length === 1 && !query.show && (
                <div className="field">
                  <label htmlFor="copy">Copy, for an edition</label>
                  <input id="copy" name="copy" defaultValue={query.copy} maxLength={9} placeholder="3, or AP-1" />
                </div>
              )}
            </div>
            {priced && (
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="prices">{kind === "checklist" ? "Values" : "Prices"}</label>
                  <select id="prices" name="prices" defaultValue={body.prices as string}>
                    <option value="none">Leave out</option>
                    <option value="retail">{kind === "checklist" ? "Show the retail price" : "Retail"}</option>
                    <option value="trade">Trade, lower by the percentage</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="trade">Trade price is lower by (%)</label>
                  <input id="trade" name="trade" inputMode="decimal" defaultValue={query.trade} />
                </div>
                <div className="field">
                  <label htmlFor="currency">Currency</label>
                  <select id="currency" name="currency" defaultValue={query.currency ?? ""}>
                    <option value="">As in the records</option>
                    {CURRENCIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="rate">What one of it costs in rupees</label>
                  <input id="rate" name="rate" inputMode="decimal" defaultValue={query.rate} placeholder="84.50" />
                </div>
              </div>
            )}
            <div className="field choices">
              {kind !== "certificate" && (
                <label>
                  <input type="checkbox" name="about" value="yes" defaultChecked={query.about === "yes"} /> With the story of each work and artist
                </label>
              )}
              {contact && (
                <label>
                  <input type="checkbox" name="mark" value="yes" defaultChecked={query.mark === "yes"} /> Write {contact.full_name}&apos;s name across each page
                </label>
              )}
            </div>
            <button type="submit" className="button-quiet">
              Update the preview
            </button>
          </form>
        </section>

        {contact ? (
          <p>
            For <Link href={`/app/contacts/${contact.id}`}>{contact.full_name}</Link> <span className="hint">{contact.email ?? "no email address"}</span> · <Link href={`/app/catalogue/quick?${new URLSearchParams(keep)}`}>Someone else</Link>
          </p>
        ) : (
          readsContacts && (
            <details open={Boolean(query.q)}>
              <summary>Make it for one person, to send a link or show prices on request</summary>
              <ContactPicker path="/app/catalogue/quick" keep={keep} q={query.q ?? ""} contacts={contacts} />
            </details>
          )
        )}

        {refused && (
          <p className="banner banner-warn" role="alert">
            {refused}
          </p>
        )}
        {preview && [...preview.problems, ...preview.warnings].length > 0 && (
          <section className="banner banner-warn" aria-labelledby="check">
            <h2 id="check">Check before it goes out</h2>
            <ul>
              {[...preview.problems, ...preview.warnings].map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>
        )}
        {preview && preview.problems.length === 0 && (
          <ActionForm action={make.bind(null, body, preview.sha256)}>
            <p className="row-actions">
              <button type="submit" name="do" value="save">
                Save, then print or make a PDF
              </button>
              {contact?.email && (
                <button type="submit" name="do" value="send" className="button-quiet">
                  Email {contact.full_name} a link
                </button>
              )}
            </p>
          </ActionForm>
        )}
        {preview && <h2>Preview</h2>}
      </div>
      {preview && <QuickDocumentView document={preview.document} />}
    </>
  );
}
