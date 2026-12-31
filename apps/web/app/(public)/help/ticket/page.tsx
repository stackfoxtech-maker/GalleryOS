import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "../../../app/action-form";
import { OUTCOMES } from "../../../../lib/grievance";
import { appealTicket } from "../actions";

export const metadata: Metadata = { title: "Your ticket · Gallery OS", robots: { index: false }, referrer: "no-referrer" };

interface Ticket {
  number: string;
  kind: string;
  status: "received" | "acknowledged" | "resolved" | "appealed";
  created_at: string;
  due_at: string;
  outcome: string | null;
  answer: string | null;
  resolved_at: string | null;
  appealed_at: string | null;
  review: "upheld" | "changed" | null;
  review_note: string | null;
  may_appeal: boolean;
}
const STATUS = { received: "Received", acknowledged: "In review", resolved: "Answered", appealed: "Appeal in review" };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** S-PUB-23 "track by ticket number". */
export default async function TicketPage({ searchParams }: { searchParams: Promise<{ number?: string }> }) {
  const { number: asked } = await searchParams;
  const number = typeof asked === "string" ? asked.trim().slice(0, 40) : "";
  let t: Ticket | null = null;
  if (number) {
    const res = await fetch(`${process.env.API_URL}/v1/grievances/${encodeURIComponent(number)}`, { cache: "no-store" });
    if (res.ok) t = await res.json();
    else if (res.status !== 404) throw new Error(`ticket: API returned ${res.status}`);
  }
  return (
    <main id="main" className="narrow" tabIndex={-1}>
      <h1>{t ? `Ticket ${t.number}` : "Follow a ticket"}</h1>
      {!t && (
        <form>
          <div className="field">
            <label htmlFor="number">Ticket number</label>
            <input id="number" name="number" defaultValue={number} placeholder="GR-1A2B-3C4D-5E6F" maxLength={40} required aria-describedby={number ? "unknown" : undefined} />
            {number && (
              <p id="unknown" className="error" role="alert">
                There is no ticket with this number. Copy it from our email.
              </p>
            )}
          </div>
          <button>Show</button>
        </form>
      )}
      {t && (
        <>
          <p>
            <strong>{STATUS[t.status]}</strong>
          </p>
          <dl className="facts">
            <dt>About</dt>
            <dd>{t.kind}</dd>
            <dt>Sent</dt>
            <dd>{when(t.created_at)}</dd>
            {t.status !== "resolved" && (
              <>
                <dt>We answer by</dt>
                <dd>{when(t.due_at)}</dd>
              </>
            )}
          </dl>
          {t.status === "received" && <p>Keep the ticket number. It is also in the email we sent you. Anyone who has it can read our answer.</p>}
          {t.answer && (
            <section aria-labelledby="answer">
              <h2 id="answer">{OUTCOMES[t.outcome!]}</h2>
              <p className="hint">{when(t.resolved_at!)}</p>
              <p className="lines">{t.answer}</p>
            </section>
          )}
          {t.appealed_at && (
            <section aria-labelledby="appeal">
              <h2 id="appeal">{t.review === "changed" ? "We changed our answer" : t.review ? "Our answer stays" : "Your appeal"}</h2>
              <p className="lines">{t.review_note ?? `Sent ${when(t.appealed_at)}. Someone who did not give the first answer is looking at it.`}</p>
            </section>
          )}
          {t.may_appeal && (
            <section aria-labelledby="disagree">
              <h2 id="disagree">You do not agree?</h2>
              <p>You can appeal once, within 30 days. Someone else will look at it.</p>
              <ActionForm action={appealTicket.bind(null, t.number)}>
                <div className="field">
                  <label htmlFor="text">Why the answer is wrong</label>
                  <textarea id="text" name="text" rows={5} maxLength={5000} required />
                </div>
                <button type="submit">Appeal</button>
              </ActionForm>
            </section>
          )}
        </>
      )}
      <p>
        <Link href="/help">Help</Link>
      </p>
    </main>
  );
}
