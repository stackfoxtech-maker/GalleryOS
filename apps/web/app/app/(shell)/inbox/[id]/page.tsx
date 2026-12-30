import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { updateEnquiry } from "../actions";
import { STAGE_LABELS, when, type Enquiry } from "../enquiry";

export const metadata: Metadata = { title: "Enquiry · Gallery OS" };

interface Consent {
  purpose: string;
  action: "granted" | "withdrawn";
  notice_version: string;
  source: string;
  at: string;
}

/** S-CRM-03 one enquiry: the question, who asked, the work, and what the gallery did about it. */
export default async function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  let enquiry: Enquiry & { consents: Consent[] };
  try {
    enquiry = await api(`/v1/enquiries/${encodeURIComponent(id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const { contact, artwork } = enquiry;
  const canWrite = gallery.permissions.includes("crm.contact.write");
  const subject = `Your enquiry${artwork ? ` about ${artwork.title}` : ""}`;

  return (
    <>
      <p className="hint">
        <Link href="/app/inbox">Inbox</Link> · {when(enquiry.created_at)}
      </p>
      <h1>{contact.name}</h1>
      <p className="hint">
        {STAGE_LABELS[enquiry.stage]}
        {enquiry.first_reply_at ? ` · Replied ${when(enquiry.first_reply_at)}` : " · Not replied yet"}
        {enquiry.utm?.link_id && ` · Came through short link ${enquiry.utm.link_id}`}
      </p>

      <section className="card stack" aria-labelledby="question">
        <h2 id="question">{artwork ? <>About <Link href={`/app/inventory/${artwork.id}`}>{artwork.title}</Link></> : "Question"}</h2>
        {enquiry.message.split(/\n{2,}/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        <p className="row-actions">
          <Link href={`/app/contacts/${contact.id}`}>Open contact</Link>
          {artwork && gallery.permissions.includes("sales.hold.write") && (
            <Link href={`/app/holds/new?artwork=${artwork.id}&contact=${contact.id}`}>Hold this work for them</Link>
          )}
        </p>
      </section>

      <section className="card stack" aria-labelledby="contact">
        <h2 id="contact">Reply</h2>
        <dl className="facts">
          {contact.email && (
            <>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${contact.email}?subject=${encodeURIComponent(subject)}`}>{contact.email}</a>
              </dd>
            </>
          )}
          {contact.phone && (
            <>
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}>{contact.phone}</a>
              </dd>
            </>
          )}
        </dl>
        {canWrite && !enquiry.first_reply_at && (
          <ActionForm action={updateEnquiry.bind(null, enquiry.id)}>
            <input type="hidden" name="replied" value="1" />
            <button type="submit">Mark as replied</button>
          </ActionForm>
        )}
        {enquiry.consents.map((c) => (
          <p key={c.at + c.purpose} className="hint">
            {c.action === "granted" ? "Agreed" : "Withdrew agreement"} to share contact details with the gallery ({c.notice_version}),{" "}
            {when(c.at)}.
          </p>
        ))}
      </section>

      {canWrite && (
        <section className="card" aria-labelledby="stage">
          <h2 id="stage">Stage</h2>
          <ActionForm action={updateEnquiry.bind(null, enquiry.id)} className="filters">
            <label htmlFor="stage-select" className="visually-hidden">
              Stage
            </label>
            <select id="stage-select" name="stage" defaultValue={enquiry.stage}>
              {Object.entries(STAGE_LABELS).map(([s, label]) => (
                <option key={s} value={s}>
                  {label}
                </option>
              ))}
            </select>{" "}
            <button type="submit" className="button-quiet">
              Save stage
            </button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
