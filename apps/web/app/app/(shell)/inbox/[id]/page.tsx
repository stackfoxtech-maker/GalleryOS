import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { Conversation, MessageFields, type Message } from "../../../../conversation";
import { MarkRead } from "../../../../mark-read";
import { ActionForm } from "../../../action-form";
import { addNote, assign, markRead, markSpam, reply, updateEnquiry } from "../actions";
import { filled, STAGE_LABELS, waited, when, type Enquiry, type Template } from "../enquiry";

export const metadata: Metadata = { title: "Enquiry · Gallery OS" };

interface Consent {
  purpose: string;
  action: "granted" | "withdrawn";
  notice_version: string;
  source: string;
  at: string;
}

interface Thread {
  id: string;
  name: string;
  gallery: string;
  advisor_id: string | null;
  waiting_since: string | null;
  seen_at: string | null;
  spam: boolean;
  open: boolean;
  files_on: boolean;
  advisors: { id: string; name: string }[];
  notes: { id: string; body: string; at: string; by: string }[];
  messages: Message[];
}

/** S-CRM-03 one enquiry: the conversation it is part of, who asked, the work, and what the gallery did about it. */
export default async function EnquiryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ use?: string }> }) {
  const [{ id }, { use }] = await Promise.all([params, searchParams]);
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  let enquiry: Enquiry & { consents: Consent[]; thread_id: string | null; on_waitlist: boolean };
  try {
    enquiry = await api(`/v1/enquiries/${encodeURIComponent(id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const { contact, artwork } = enquiry;
  const canWrite = gallery.permissions.includes("crm.contact.write");
  const thread = enquiry.thread_id ? await api<Thread>(`/v1/threads/${enquiry.thread_id}`, { tenant: gallery.id }) : null;
  const templates = thread && canWrite ? await api<Template[]>("/v1/reply-templates", { tenant: gallery.id }) : [];
  const template = templates.find((t) => t.id === use);
  const last = thread?.messages.at(-1);
  const subject = `Your enquiry${artwork ? ` about ${artwork.title}` : ""}`;

  return (
    <>
      <p className="hint">
        <Link href="/app/inbox">Inbox</Link> · {when(enquiry.created_at)}
      </p>
      <h1>{contact.name}</h1>
      <p className="hint">
        {STAGE_LABELS[enquiry.stage]}
        {enquiry.on_waitlist && " · On the waitlist"}
        {enquiry.first_reply_at ? ` · Replied ${when(enquiry.first_reply_at)}` : " · Not replied yet"}
        {thread?.waiting_since && ` · Waiting ${waited(thread.waiting_since).toLowerCase()}`}
        {thread?.spam && " · Spam"}
        {enquiry.utm?.link_id && ` · Came through short link ${enquiry.utm.link_id}`}
      </p>

      <section className="card stack" aria-labelledby="question">
        <h2 id="question">{artwork ? <>About <Link href={`/app/inventory/${artwork.id}`}>{artwork.title}</Link></> : "Question"}</h2>
        {!thread &&
          enquiry.message.split(/\n{2,}/).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        <p className="row-actions">
          <Link href={`/app/contacts/${contact.id}`}>Open contact</Link>
          {artwork && gallery.permissions.includes("sales.hold.write") && (
            <Link href={`/app/holds/new?artwork=${artwork.id}&contact=${contact.id}`}>Hold this work for them</Link>
          )}
          {artwork && gallery.permissions.includes("sales.offer.write") && (
            <Link href={`/app/offers/new?artwork=${artwork.id}&contact=${contact.id}`}>Add their offer</Link>
          )}
        </p>
      </section>

      {thread && (
        <section className="stack" aria-labelledby="conversation">
          <h2 id="conversation">Conversation</h2>
          <MarkRead action={markRead.bind(null, thread.id)} last={last && !last.from_gallery ? last.id : undefined} />
          <Conversation messages={thread.messages} gallerySide names={{ gallery: thread.gallery, person: contact.name }} seenAt={thread.seen_at} files="/app/inbox/files" />
          {canWrite && thread.open && (
            <div className="card stack">
              {templates.length > 0 && (
                <p className="row-actions">
                  <span className="hint">Saved replies:</span>
                  {templates.map((t) => (
                    <Link key={t.id} href={`/app/inbox/${id}?use=${t.id}#message-body`} scroll={false} aria-current={t === template ? "true" : undefined}>
                      {t.name}
                    </Link>
                  ))}
                </p>
              )}
              <ActionForm key={template?.id} action={reply.bind(null, thread.id)}>
                <MessageFields filesOn={thread.files_on} text={template && filled(template, { name: contact.name, work: artwork?.title, gallery: thread.gallery })} />
                <button type="submit">Send</button>
              </ActionForm>
            </div>
          )}
          {!thread.open && <p className="card">{contact.closed ? "This person took their contact details back. Do not write to or call them." : `${contact.name} no longer takes messages here. Use their email or phone, if they agreed to it.`}</p>}
        </section>
      )}

      <section className="card stack" aria-labelledby="contact">
        <h2 id="contact">{thread ? "By email or phone" : "Reply"}</h2>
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

      {thread && (
        <section className="card stack" aria-labelledby="team">
          <h2 id="team">For your team</h2>
          <p className="hint">{contact.name} never sees this.</p>
          {thread.notes.map((n) => (
            <p key={n.id} className="lines">
              {n.body}
              <br />
              <span className="hint">
                {n.by}, {when(n.at)}
              </span>
            </p>
          ))}
          {canWrite && (
            <>
              <ActionForm action={addNote.bind(null, contact.id)}>
                <div className="field">
                  <label htmlFor="note">Note</label>
                  <textarea id="note" name="note" rows={2} maxLength={2000} required />
                </div>
                <button className="button-quiet">Add note</button>
              </ActionForm>
              <ActionForm action={assign.bind(null, thread.id)}>
                <div className="field">
                  <label htmlFor="advisor">Looked after by</label>
                  <select id="advisor" name="advisor" defaultValue={thread.advisor_id ?? ""}>
                    <option value="">Nobody</option>
                    {thread.advisors.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button className="button-quiet">Save</button>
              </ActionForm>
              <ActionForm action={markSpam.bind(null, thread.id, !thread.spam)}>
                <button className="button-quiet">{thread.spam ? "Not spam" : "Mark as spam"}</button>
              </ActionForm>
            </>
          )}
        </section>
      )}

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
