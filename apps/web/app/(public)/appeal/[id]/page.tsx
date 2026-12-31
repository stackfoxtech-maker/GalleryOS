import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LABELS, type Label } from "../../../../lib/moderation";
import { asPerson } from "../../../../lib/visitor";
import { ActionForm } from "../../../app/action-form";
import { appeal } from "../../moderation-actions";

export const metadata: Metadata = { title: "A decision about your content · Gallery OS", robots: { index: false } };

interface Decision {
  id: string;
  type: string;
  title: string;
  text: string | null;
  outcome: "remove" | "restrict" | "label";
  label: Label | null;
  reason: string;
  copyright: boolean;
  note: string | null;
  decided_at: string;
  appealed_at: string | null;
  appeal: string | null;
  review: "upheld" | "restored" | null;
  review_note: string | null;
  may_appeal: boolean;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" });

/** §12.10 "decision, appeal": what we decided about their content and why, and one appeal. For copyright it is the counter-notice of ADM-003. */
export default async function AppealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await asPerson<Decision>(`/decisions/${encodeURIComponent(id)}`, `/appeal/${id}`);
  if (!d) notFound();
  const done = { remove: "We took it down.", restrict: "It no longer shows in lists, search and feeds. Its own page still works.", label: `It now carries the label "${d.label && LABELS[d.label]}".` }[d.outcome];
  return (
    <main id="main" className="narrow" tabIndex={-1}>
      <h1>{d.title}</h1>
      {d.text && <blockquote className="lines">{d.text}</blockquote>}
      <p>{d.review === "restored" ? "We changed our decision: it is back as it was." : done}</p>
      <dl className="facts">
        <dt>Rule</dt>
        <dd>{d.reason}</dd>
        <dt>Reason</dt>
        <dd className="lines">{d.note}</dd>
        <dt>Decided</dt>
        <dd>{day(d.decided_at)}</dd>
      </dl>
      {d.appealed_at && (
        <section aria-labelledby="appeal">
          <h2 id="appeal">Your appeal</h2>
          <p className="hint">Sent {day(d.appealed_at)}</p>
          <p className="lines">{d.appeal}</p>
          {!d.review && <p>Someone who did not make the first decision is looking at it. You will get an email within 7 days.</p>}
        </section>
      )}
      {d.review && (
        <section aria-labelledby="answer">
          <h2 id="answer">{d.review === "upheld" ? "The decision stays" : "Our answer"}</h2>
          <p className="lines">{d.review_note}</p>
        </section>
      )}
      {d.may_appeal ? (
        <section aria-labelledby="send">
          <h2 id="send">{d.copyright ? "Send a counter-notice" : "Appeal"}</h2>
          <p>Say why the decision is wrong. You can do this once, within 30 days of the decision.</p>
          <ActionForm action={appeal.bind(null, d.id)}>
            <div className="field">
              <label htmlFor="statement">{d.copyright ? "What right you have to use this" : "Why the decision is wrong"}</label>
              <textarea id="statement" name="statement" rows={6} maxLength={3000} required />
            </div>
            {d.copyright && (
              <label className="check">
                <input type="checkbox" name="declared" required /> I own the rights or have permission, and I say so in good faith. You may pass this statement to the person who complained.
              </label>
            )}
            <button type="submit">Send</button>
          </ActionForm>
        </section>
      ) : (
        !d.appealed_at && !d.review && <p className="hint">The time to appeal has passed.</p>
      )}
    </main>
  );
}
