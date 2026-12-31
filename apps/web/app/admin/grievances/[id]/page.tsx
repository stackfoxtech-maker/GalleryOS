import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, left, when } from "../../../../lib/admin";
import { OUTCOMES, TEMPLATES } from "../../../../lib/grievance";
import { OUTCOMES as DECISIONS } from "../../../../lib/moderation";
import { ActionForm } from "../../../app/action-form";
import { acknowledgeGrievance, holdGrievance, resolveGrievance, reviewGrievance } from "../../actions";

export const metadata: Metadata = { title: "Ticket · Admin" };

interface Ticket {
  id: string;
  number: string;
  kind: string;
  source: "web" | "email" | "letter" | "authority";
  name: string;
  email: string | null;
  phone: string | null;
  url: string | null;
  body: string;
  status: "received" | "acknowledged" | "resolved" | "appealed";
  created_at: string;
  due_at: string;
  outcome: string | null;
  answer: string | null;
  resolved_at: string | null;
  resolved_by_me: boolean | null;
  appeal_text: string | null;
  appealed_at: string | null;
  review: "upheld" | "changed" | null;
  review_note: string | null;
  legal_hold: string | null;
  wiped_at: string | null;
  case_id: string | null;
  case_status: string | null;
  case_outcome: string | null;
  history: { action: string; at: string; note: string | null; by: string | null }[];
}
const SOURCE = { web: "the website", email: "email", letter: "letter", authority: "a court or authority" };
const ACTIONS: Record<string, string> = {
  "grievance.enter": "Added",
  "grievance.acknowledge": "Acknowledged",
  "grievance.resolve": "Answered",
  "grievance.review": "Appeal answered",
  "grievance.hold": "Put on legal hold",
  "grievance.release": "Legal hold ended",
};

/** S-ADM-05: one ticket, its content case, the answer and the legal hold. */
export default async function GrievancePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ start?: string }> }) {
  const [{ id }, { start }] = await Promise.all([params, searchParams]);
  const g = await adminApi<Ticket>(`/grievances/${encodeURIComponent(id)}`);
  const template = start && Object.hasOwn(TEMPLATES, start) ? start : null;
  const open = g.status === "received" || g.status === "acknowledged";
  return (
    <>
      <p className="hint">
        <Link href="/admin/grievances">Grievances</Link>
      </p>
      <h1>{g.number}</h1>
      <p>
        <strong>{g.kind}</strong>
        {g.status !== "resolved" && (
          <>
            {" "}
            · <span className={Date.parse(g.due_at) < Date.now() ? "error" : undefined}>{left(g.due_at)}</span>
          </>
        )}
        {g.legal_hold && " · Legal hold"}
      </p>
      <section className="card stack" aria-labelledby="message">
        <h2 id="message">Message</h2>
        {g.wiped_at ? <p>Deleted {when(g.wiped_at)}, after its time to be kept.</p> : <p className="lines wrap">{g.body}</p>}
        <dl className="facts">
          <dt>From</dt>
          <dd>{g.name || "Deleted"}</dd>
          {g.email && (
            <>
              <dt>Email</dt>
              <dd className="wrap">{g.email}</dd>
            </>
          )}
          {g.phone && (
            <>
              <dt>Phone</dt>
              <dd>{g.phone}</dd>
            </>
          )}
          {g.url && (
            <>
              <dt>Page</dt>
              <dd className="wrap">{g.url}</dd>
            </>
          )}
          <dt>Came by</dt>
          <dd>
            {SOURCE[g.source]}, {when(g.created_at)}
          </dd>
          <dt>Content</dt>
          <dd>{g.case_id ? <Link href={`/admin/moderation/${g.case_id}`}>{g.case_status === "open" ? "Decide about the content" : DECISIONS[g.case_outcome!]}</Link> : "No page on this site that is public"}</dd>
        </dl>
        {g.status === "received" && (
          <ActionForm action={acknowledgeGrievance.bind(null, g.id)}>
            <button type="submit" className="button-quiet">
              I am working on it
            </button>
          </ActionForm>
        )}
      </section>

      {open && (
        <section className="card stack" aria-labelledby="answer">
          <h2 id="answer">Answer</h2>
          {g.case_status === "open" && <p className="banner banner-warn">Decide about the content first. Then this ticket can be closed.</p>}
          <nav className="filters" aria-label="Start from a text">
            {Object.entries(OUTCOMES).map(([value, label]) => (
              <Link key={value} href={`/admin/grievances/${g.id}?start=${value}#answer`} aria-current={value === template ? "true" : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          {template ? (
            <ActionForm key={template} action={resolveGrievance.bind(null, g.id)}>
              <input type="hidden" name="outcome" value={template} />
              <div className="field">
                <label htmlFor="text">{OUTCOMES[template]}: what we write to them</label>
                <textarea id="text" name="answer" rows={7} maxLength={5000} defaultValue={TEMPLATES[template]} required aria-describedby="text-hint" />
                <p id="text-hint" className="hint">
                  Fill in what is in square brackets.
                </p>
              </div>
              <button type="submit">Send and close</button>
            </ActionForm>
          ) : (
            <p>Choose the outcome to start the answer.</p>
          )}
        </section>
      )}

      {g.answer && (
        <section className="card stack" aria-labelledby="answered">
          <h2 id="answered">{OUTCOMES[g.outcome!]}</h2>
          <p className="hint">{when(g.resolved_at!)}</p>
          <p className="lines">{g.answer}</p>
        </section>
      )}
      {g.appealed_at && (
        <section className="card stack" aria-labelledby="appeal">
          <h2 id="appeal">Appeal</h2>
          <p className="hint">{when(g.appealed_at)}</p>
          <p className="lines wrap">{g.appeal_text}</p>
          {g.review ? (
            <p className="lines">
              <strong>{g.review === "upheld" ? "Answer kept" : "Answer changed"}</strong>
              {"\n"}
              {g.review_note}
            </p>
          ) : g.resolved_by_me ? (
            <p>You gave the first answer, so someone else has to answer the appeal.</p>
          ) : (
            <div className="claims">
              {(["upheld", "changed"] as const).map((r) => (
                <ActionForm key={r} action={reviewGrievance.bind(null, g.id, r)}>
                  <div className="field">
                    <label htmlFor={`note-${r}`}>What we write to them</label>
                    <textarea id={`note-${r}`} name="note" rows={4} maxLength={5000} required />
                  </div>
                  <button type="submit" className={r === "changed" ? "button-quiet" : undefined}>
                    {r === "upheld" ? "Keep the answer" : "Change the answer"}
                  </button>
                </ActionForm>
              ))}
            </div>
          )}
        </section>
      )}

      {!g.wiped_at && (
        <section className="card stack" aria-labelledby="hold">
          <h2 id="hold">Legal hold</h2>
          <p>Without a hold, names and texts are deleted 3 years after the ticket is closed.</p>
          <ActionForm action={holdGrievance.bind(null, g.id)}>
            <div className="field">
              <label htmlFor="reason">Why it must be kept, for example a case number. Empty ends the hold.</label>
              <input id="reason" name="reason" maxLength={500} defaultValue={g.legal_hold ?? ""} />
            </div>
            <button type="submit" className="button-quiet">
              Save
            </button>
          </ActionForm>
        </section>
      )}
      {g.history.length > 0 && (
        <section aria-labelledby="log">
          <h2 id="log">Log</h2>
          <ul className="timeline">
            {g.history.map((h, i) => (
              <li key={i}>
                {ACTIONS[h.action] ?? h.action} by {h.by} <span className="hint">{when(h.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
