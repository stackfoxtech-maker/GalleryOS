import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { RecordFiles } from "../../files/record-files";
import { when } from "../../inbox/enquiry";
import { logActivity, saveContact } from "../actions";
import { ContactFields, TYPES, type Advisor, type Contact } from "../contact-fields";

export const metadata: Metadata = { title: "Contact · Gallery OS" };

interface Details extends Contact {
  merged_into: string | null;
  has_account: boolean;
  /** They took their details back: nothing may be added or changed, and what the law does not ask for goes. */
  erasure_requested_at: string | null;
  erased_at: string | null;
  kept: { what: string[] | null; until: string | null } | null;
  duplicates: { id: string; full_name: string; email: string | null; phone: string | null }[];
  consents: { purpose: string; action: "granted" | "withdrawn"; notice_version: string; at: string }[];
}

interface Entry {
  id: string;
  kind: "enquiry" | "note" | "call" | "visit" | "meeting" | "hold" | "hold_released" | "hold_expired" | "hold_sold" | "offer_offer" | "offer_offer_ours" | "offer_counter" | "offer_counter_ours" | "offer_accept" | "offer_accept_ours" | "offer_decline" | "offer_decline_ours" | "offer_expire" | "quote" | "proforma" | "tax_invoice" | "credit_note" | "payment" | "refund" | "document";
  at: string;
  body: string | null;
  artwork: string | null;
  artwork_id: string | null;
  by: string | null;
}

const KINDS: Record<Entry["kind"], string> = {
  enquiry: "Enquired",
  note: "Note",
  call: "Call",
  visit: "Visit",
  meeting: "Meeting",
  hold: "Hold placed",
  hold_released: "Hold released",
  hold_expired: "Hold ran out",
  hold_sold: "Hold ended, sold",
  offer_offer: "Made an offer",
  offer_offer_ours: "We made an offer",
  offer_counter: "Made a counter-offer",
  offer_counter_ours: "We made a counter-offer",
  offer_accept: "Agreed to our offer",
  offer_accept_ours: "We agreed to their offer",
  offer_decline: "Turned down an offer",
  offer_decline_ours: "We turned down an offer",
  offer_expire: "Offer ran out",
  quote: "Quote",
  proforma: "Proforma",
  tax_invoice: "Invoice",
  credit_note: "Credit note",
  payment: "Paid",
  refund: "Refunded",
  document: "Sent a document",
};

const PURPOSES: Record<string, string> = {
  enquiry_contact_share: " that the gallery may use their details to answer an enquiry",
  email_marketing: " to news from the gallery by email",
  whatsapp_marketing: " to news from the gallery by WhatsApp",
};

/** S-CRM-02 contact 360. shortcut: no views, owned works, relationships, important dates or PAN yet. */
export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const id = encodeURIComponent((await params).id);
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  const can = (key: string) => gallery.permissions.includes(key);
  const tenant = { tenant: gallery.id };
  let contact: Details;
  try {
    contact = await api(`/v1/contacts/${id}`, tenant);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  if (contact.merged_into) redirect(`/app/contacts/${contact.merged_into}`);
  const closed = contact.erasure_requested_at !== null;
  const canWrite = can("crm.contact.write") && !closed;
  const [{ entries }, advisors] = await Promise.all([
    api<{ entries: Entry[] }>(`/v1/contacts/${id}/timeline`, tenant),
    canWrite ? api<Advisor[]>("/v1/contacts/advisors", tenant) : [],
  ]);

  return (
    <>
      <p className="hint">
        <Link href="/app/contacts">Contacts</Link>
      </p>
      <h1>{contact.full_name}</h1>
      <p className="hint">
        {contact.types.map((t) => TYPES[t]).join(", ")}
        {contact.email && (
          <>
            {" "}
            · <a href={`mailto:${contact.email}`}>{contact.email}</a>
          </>
        )}
        {contact.phone && (
          <>
            {" "}
            · <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}>{contact.phone}</a>
          </>
        )}
      </p>
      {closed && !contact.erased_at && (
        <section className="banner banner-warn" aria-labelledby="erasure">
          <h2 id="erasure">This person took their details back on {when(contact.erasure_requested_at!)}</h2>
          <p>Do not write to or call them. Within two days we delete your notes about them and the conversation.</p>
          <p>
            {contact.kept?.what
              ? `The law makes you keep their name and contact details with: ${contact.kept.what.join(", ")}. Use them only for that. We delete them on ${when(contact.kept.until!)}.`
              : "Nothing has to be kept, so we delete the contact too."}{" "}
            Please also delete what you keep elsewhere.
          </p>
        </section>
      )}
      {can("sales.invoice.draft") && !closed && (
        <p>
          <Link href={`/app/invoices/new?contact=${contact.id}`} className="button button-quiet">
            New quote or invoice
          </Link>
        </p>
      )}
      {contact.duplicates.length > 0 && (
        <section className="banner banner-warn" aria-labelledby="duplicates">
          <h2 id="duplicates">Possible duplicates</h2>
          <ul>
            {contact.duplicates.map((d) => (
              <li key={d.id}>
                <Link href={`/app/contacts/${d.id}`}>{d.full_name}</Link> {[d.email, d.phone].filter(Boolean).join(" · ")}
                {can("crm.contact.merge") && (
                  <>
                    {" "}
                    · <Link href={`/app/contacts/${id}/merge?with=${d.id}`}>Compare and merge</Link>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {canWrite && (
        <section className="card" aria-labelledby="log">
          <h2 id="log">Log a note, call or visit</h2>
          <ActionForm action={logActivity.bind(null, contact.id)}>
            <div className="field">
              <label htmlFor="kind">What</label>
              <select id="kind" name="kind" defaultValue="note">
                {(["note", "call", "visit", "meeting"] as const).map((k) => (
                  <option key={k} value={k}>
                    {KINDS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="body">Details</label>
              <textarea id="body" name="body" rows={3} maxLength={5000} required />
            </div>
            <button type="submit">Add</button>
          </ActionForm>
        </section>
      )}
      <section className="card" aria-labelledby="timeline">
        <h2 id="timeline">Timeline</h2>
        {entries.length === 0 && <p className="hint">Nothing yet.</p>}
        <ol className="timeline">
          {entries.map((e) => (
            <li key={e.kind + e.id}>
              <strong>{KINDS[e.kind]}</strong>
              {e.artwork && (
                <>
                  {" "}
                  · <Link href={`/app/inventory/${e.artwork_id}`}>{e.artwork}</Link>
                </>
              )}{" "}
              <span className="hint">
                {when(e.at)}
                {e.by && `, ${e.by}`}
              </span>
              {e.body &&
                (["quote", "proforma", "tax_invoice", "credit_note", "document"].includes(e.kind) ? (
                  <p>
                    <Link href={e.kind === "document" ? `/app/catalogue/quick/${e.id}` : `/app/invoices/${e.id}`}>{e.body}</Link>
                  </p>
                ) : (
                  <p className="lines">{e.body}</p>
                ))}
              {e.kind === "enquiry" && <Link href={`/app/inbox/${e.id}`}>Open the enquiry</Link>}
            </li>
          ))}
        </ol>
      </section>
      {canWrite && (
        <section className="card" aria-labelledby="details">
          <h2 id="details">Details</h2>
          <ActionForm action={saveContact.bind(null, contact.id)}>
            <ContactFields contact={contact} advisors={advisors} />
            <button type="submit">Save changes</button>
          </ActionForm>
        </section>
      )}
      {can("crm.contact.write") && <RecordFiles tenant={gallery.id} record="contact" id={contact.id} edit={!closed} />}
      <section className="card" aria-labelledby="consent">
        <h2 id="consent">Consent</h2>
        {contact.consents.length === 0 ? (
          <p className="hint">No consent recorded. Do not send marketing to this person.</p>
        ) : (
          <>
          <p>
            {(["email_marketing", "whatsapp_marketing"] as const).map((purpose) => (
              <span key={purpose}>
                News by {purpose === "email_marketing" ? "email" : "WhatsApp"}: <strong>{contact.consents.find((c) => c.purpose === purpose)?.action === "granted" ? "yes" : "no, do not send any"}</strong>
                <br />
              </span>
            ))}
          </p>
          <ul>
            {contact.consents.map((c) => (
              <li key={c.at + c.purpose}>
                {c.action === "granted" ? "Agreed" : "Withdrew agreement"}
                {PURPOSES[c.purpose] ?? `: ${c.purpose}`}{" "}
                <span className="hint">
                  {c.notice_version}, {when(c.at)}
                </span>
              </li>
            ))}
          </ul>
          </>
        )}
      </section>
    </>
  );
}
