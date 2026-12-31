import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { STATUS_LABELS } from "../../inventory/artwork-fields";
import { day, money } from "../../invoices/invoice";
import { RecordFiles } from "../../files/record-files";
import { when } from "../../inbox/enquiry";
import { logActivity, noteConsent, saveContact, setFollowUp } from "../actions";
import { ContactFields, TYPES, type Advisor, type Contact, type Listed } from "../contact-fields";

export const metadata: Metadata = { title: "Contact · Gallery OS" };

interface Details extends Contact {
  merged_into: string | null;
  has_account: boolean;
  /** They took their details back: nothing may be added or changed, and what the law does not ask for goes. */
  erasure_requested_at: string | null;
  erased_at: string | null;
  kept: { what: string[] | null; until: string | null } | null;
  duplicates: { id: string; full_name: string; email: string | null; phone: string | null }[];
  consents: { purpose: string; action: "granted" | "withdrawn"; notice_version: string; source: string; at: string }[];
  news: Listed["news"];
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

interface Works {
  bought: { id: string; artwork_id: string; title: string; artist: string; invoice_id: string; number: string; issued_at: string; total_minor: number | null }[];
  interested: { id: string; title: string; artist: string; status: string; how: (keyof typeof HOW)[]; at: string }[];
  /** Null for people who may not see invoices. */
  spent: { total_minor: number; invoices: number; last_at: string | null } | null;
}

const HOW = { asked: "asked about it", held: "had it on hold", offered: "made or got an offer", waiting: "on the waitlist" };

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

/** How staff heard it; the other sources are pages where the person clicked. */
const TOLD: Record<string, string> = { in_person: "in person", on_paper: "on paper", by_email: "by email", by_phone: "by phone" };

/** S-CRM-02 contact 360. What someone looked at or saved stays theirs: nobody else reads it. Relationships and important dates are release 2. */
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
  const sends = can("catalogue.publication.write") && !closed;
  const [{ entries }, works, advisors] = await Promise.all([
    api<{ entries: Entry[] }>(`/v1/contacts/${id}/timeline`, tenant),
    api<Works>(`/v1/contacts/${id}/works`, tenant),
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
        <section className="card" aria-labelledby="follow-up">
          <h2 id="follow-up">{contact.follow_up_on ? `Get back to them on ${day(contact.follow_up_on)}` : "Get back to them"}</h2>
          {contact.follow_up_note && <p className="lines">{contact.follow_up_note}</p>}
          {contact.follow_up_on && (
            <ActionForm action={setFollowUp.bind(null, contact.id, true)}>
              <button type="submit">Done</button>
            </ActionForm>
          )}
          <details open={!contact.follow_up_on}>
            <summary>{contact.follow_up_on ? "Change the date" : "Set a date"}</summary>
            <ActionForm key={contact.follow_up_on} action={setFollowUp.bind(null, contact.id, false)}>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="on">Date</label>
                  <input id="on" name="on" type="date" defaultValue={contact.follow_up_on ?? ""} required />
                </div>
                <div className="field">
                  <label htmlFor="note">About</label>
                  <input id="note" name="note" defaultValue={contact.follow_up_note ?? ""} maxLength={500} />
                </div>
              </div>
              <button type="submit" className="button-quiet">
                Save the date
              </button>
            </ActionForm>
          </details>
          <p className="hint">On the day, they show on the dashboard and under Contacts to get back to.</p>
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
      <section className="card" aria-labelledby="bought">
        <h2 id="bought">Bought</h2>
        {works.spent && works.spent.invoices > 0 && (
          <p>
            <strong>{money(works.spent.total_minor)}</strong> with tax, on {works.spent.invoices === 1 ? "1 invoice" : `${works.spent.invoices} invoices`}, the last on {day(works.spent.last_at!)}.
          </p>
        )}
        {works.bought.length === 0 ? (
          <p className="hint">No works yet.</p>
        ) : (
          <ul>
            {works.bought.map((w) => (
              <li key={w.id}>
                <Link href={`/app/inventory/${w.artwork_id}`}>{w.title}</Link> by {w.artist}{" "}
                <span className="hint">
                  {day(w.issued_at)}
                  {w.total_minor !== null && (
                    <>
                      , {money(w.total_minor)}, <Link href={`/app/invoices/${w.invoice_id}`}>{w.number}</Link>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="interested">
        <h2 id="interested">Interested in</h2>
        {works.interested.length === 0 ? (
          <p className="hint">Works they ask about, hold, make an offer on or wait for show here.</p>
        ) : (
          <form action="/app/catalogue/quick">
            <input type="hidden" name="contact" value={contact.id} />
            <ul className={sends ? "plain-list" : undefined}>
              {works.interested.map((w) => (
                <li key={w.id} className={sends ? "pick" : undefined} style={{ alignItems: "center" }}>
                  {sends && <input type="checkbox" name="id" value={w.id} aria-label={`Send ${w.title}`} />}
                  <span>
                    <Link href={`/app/inventory/${w.id}`}>{w.title}</Link> by {w.artist}{" "}
                    <span className="hint">
                      {STATUS_LABELS[w.status]} · {w.how.map((h) => HOW[h]).join(", ")}
                    </span>
                    {can("sales.offer.write") && !closed && ["available", "on_hold", "reserved"].includes(w.status) && (
                      <>
                        {" "}
                        · <Link href={`/app/offers/new?artwork=${w.id}&contact=${contact.id}`}>Add an offer</Link>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {sends && (
              <button type="submit" className="button-quiet">
                Send a price list of the ticked works
              </button>
            )}
          </form>
        )}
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
        <p>
          {(["email_marketing", "whatsapp_marketing"] as const).map((purpose) => (
            <span key={purpose}>
              News by {purpose === "email_marketing" ? "email" : "WhatsApp"}: <strong>{contact.news.includes(purpose) ? "yes" : "no, do not send any"}</strong>
              <br />
            </span>
          ))}
        </p>
        {!closed && contact.news.length > 0 && (
          <p>
            <Link href={`/app/contacts/news?id=${contact.id}`}>Send news</Link>
          </p>
        )}
        {contact.consents.length > 0 && (
          <ul>
            {contact.consents.map((c) => (
              <li key={c.at + c.purpose}>
                {c.action === "granted" ? "Agreed" : "Withdrew agreement"}
                {PURPOSES[c.purpose] ?? `: ${c.purpose}`}{" "}
                <span className="hint">
                  {c.source in TOLD ? `told us ${TOLD[c.source]}` : c.notice_version}, {when(c.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canWrite && (
          <details>
            <summary>Note what they told you</summary>
            <ActionForm action={noteConsent.bind(null, contact.id)}>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="purpose">News by</label>
                  <select id="purpose" name="purpose">
                    <option value="email_marketing">Email</option>
                    <option value="whatsapp_marketing">WhatsApp</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="agreed">They said</label>
                  <select id="agreed" name="agreed" defaultValue={contact.has_account ? "no" : ""} required>
                    {!contact.has_account && <option value="">Choose</option>}
                    {!contact.has_account && <option value="yes">Yes, send it</option>}
                    <option value="no">No, stop</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="how">How they told you</label>
                  <select id="how" name="how">
                    {Object.entries(TOLD).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label[0]!.toUpperCase() + label.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button type="submit" className="button-quiet">
                Note it
              </button>
            </ActionForm>
            <p className="hint">
              {contact.has_account ? "They have an account, so only they can say yes, on their privacy page. You can note a no." : "Note a yes only when they really said so: you may have to prove it. It stays in the history with your name in the log."}
            </p>
          </details>
        )}
      </section>
    </>
  );
}
