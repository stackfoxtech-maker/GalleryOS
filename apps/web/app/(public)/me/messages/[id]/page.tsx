import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asPerson } from "../../../../../lib/visitor";
import { ActionForm } from "../../../../app/action-form";
import { Conversation, MessageFields, type Message } from "../../../../conversation";
import { MarkRead } from "../../../../mark-read";
import { block } from "../../../follow-actions";
import { ReportLink } from "../../../report-link";
import { answer, leave, markRead } from "../actions";

export const metadata: Metadata = { title: "Conversation · Gallery OS" };

interface Thread {
  id: string;
  gallery: string;
  slug: string | null;
  listed: boolean;
  verified: boolean;
  open: boolean;
  blocked: boolean;
  reply_hours: number | null;
  files_on: boolean;
  seen_at: string | null;
  messages: Message[];
}

/** "Usually answers within…", rounded up, from the gallery's answers of the last 90 days. */
const usual = (hours: number) => (hours <= 1 ? "an hour" : hours <= 24 ? `${Math.ceil(hours)} hours` : `${Math.ceil(hours / 24)} days`);

/** S-ACC-04 one conversation. A blocked gallery's can only be read. */
export default async function ConversationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ correct?: string }> }) {
  const [{ id }, { correct }] = await Promise.all([params, searchParams]);
  const here = `/me/messages/${id}`;
  const t = await asPerson<Thread>(`/me/threads/${encodeURIComponent(id)}`, here);
  if (!t) notFound();
  const last = t.messages.at(-1);
  return (
    <div className="measure">
      <p className="hint">
        <Link href="/me/messages">Messages</Link>
      </p>
      <h1>{t.gallery}</h1>
      <p className="hint">
        {[t.verified && "Verified gallery", t.reply_hours !== null && `Usually answers within ${usual(t.reply_hours)}`].filter(Boolean).join(" · ")}
        {t.listed && t.slug && (
          <>
            {(t.verified || t.reply_hours !== null) && " · "}
            <Link href={`/g/${t.slug}`}>Open the gallery&apos;s page</Link>
          </>
        )}
      </p>
      <MarkRead action={markRead.bind(null, id)} last={last?.from_gallery ? last.id : undefined} />
      <Conversation messages={t.messages} gallerySide={false} names={{ gallery: t.gallery, person: "You" }} seenAt={t.seen_at} files="/me/messages/files" />
      {t.blocked ? (
        <p className="card">You blocked this gallery, so neither of you can write here.</p>
      ) : !t.open ? (
        <p className="card">{t.gallery} cannot take messages now.</p>
      ) : (
        <section className="card stack" aria-labelledby="answer">
          <h2 id="answer">Write</h2>
          <ActionForm action={answer.bind(null, id)}>
            <MessageFields filesOn={t.files_on} text={correct ? "Please correct my contact details. The right ones are: " : undefined} />
            <button type="submit">Send</button>
          </ActionForm>
          <p className="hint">
            Pay only for an invoice from the gallery, and check the bank details with them by phone. Be careful when someone asks you to pay another way or to hurry. Never give anyone your code.
          </p>
        </section>
      )}
      <div className="row-actions">
        {t.slug && (
          <form action={block.bind(null, t.slug, here, !t.blocked)}>
            <button className="button-quiet">{t.blocked ? "Allow this gallery again" : "Block this gallery"}</button>
          </form>
        )}
        <ActionForm action={leave.bind(null, id)}>
          <button className="button-quiet">Leave the conversation</button>
        </ActionForm>
        {t.listed && t.slug && <ReportLink type="gallery" target={t.slug} />}
      </div>
      <p className="hint">When you leave, the gallery keeps what was written, like any letter, but cannot write to you here.</p>
    </div>
  );
}
