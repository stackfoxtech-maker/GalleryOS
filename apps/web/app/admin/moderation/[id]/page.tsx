import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, left, when } from "../../../../lib/admin";
import { LABELS, OUTCOMES, type Label } from "../../../../lib/moderation";
import { ActionForm } from "../../../app/action-form";
import { decideCase, reviewCase } from "../../actions";

export const metadata: Metadata = { title: "Report · Admin" };

interface Case {
  id: string;
  type: string;
  title: string;
  reason: string;
  source: "report" | "screen" | "grievance";
  tickets: { id: string; number: string; at: string }[];
  text: string | null;
  /** null for a message, which has no page of its own. */
  url: string | null;
  images: string[];
  changed: boolean;
  now: { text: string | null; images: string[]; public: boolean } | null;
  gallery: { id: string; name: string } | null;
  legal: boolean;
  due_at: string;
  created_at: string;
  status: "open" | "actioned" | "appealed" | "closed";
  before: number;
  limit: { effect: "removed" | "restricted" | "held" | null; label: Label | null } | null;
  reports: { name: string; reason: string; note: string | null; at: string; reports: number; agreed: number }[];
  others: { id: string; title: string; reason: string; outcome: string; review: string | null; decided_at: string }[];
  history: { action: string; at: string; note: string | null; by: string | null }[];
  allowed: string[];
  decision: { outcome: string; label: Label | null; note: string | null; notify: boolean; at: string; by: string | null; mine: boolean } | null;
  appeal: { text: string; at: string; review: "upheld" | "restored" | null; note: string | null; by: string | null; reviewed_at: string | null } | null;
}

const EFFECT = { removed: "Taken down now", restricted: "Left out of lists now", held: "Held: only its author sees it" };
const ACTIONS: Record<string, string> = {
  "moderation.remove": "Taken down",
  "moderation.restrict": "Left out of lists",
  "moderation.label": "Labelled",
  "moderation.dismiss": "Closed, nothing wrong",
  "moderation.upheld": "Appeal answered, decision kept",
  "moderation.restored": "Put back",
};
const CHOICE: Record<string, string> = {
  remove: "Take it down",
  restrict: "Leave it out of lists, search and feeds",
  label: "Put a label on it",
  dismiss: "Nothing wrong, close the report",
};

/** S-ADM-04: the content as it was reported, who reported it, the owner's record, and the decision. */
export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const c = await adminApi<Case>(`/moderation/${encodeURIComponent((await params).id)}`);
  return (
    <>
      <p className="hint">
        <Link href="/admin/moderation">Moderation</Link>
      </p>
      <h1>{c.title}</h1>
      <p>
        <strong>{c.reason}</strong>
        {(c.status === "open" || c.status === "appealed") && (
          <>
            {" "}
            · <span className={Date.parse(c.due_at) < Date.now() ? "error" : undefined}>{left(c.due_at)}</span>
            {c.legal && " · Legal deadline"}
          </>
        )}
      </p>
      <section className="card stack" aria-labelledby="content">
        <h2 id="content">As it was reported</h2>
        {c.text ? <blockquote className="lines">{c.text}</blockquote> : <p className="hint">No text.</p>}
        {c.images.length > 0 && (
          <div className="post-images">
            {c.images.map((src, i) => (
              <img key={i} src={src} alt={`Picture ${i + 1} of the reported ${c.type}`} loading="lazy" className="evidence" />
            ))}
          </div>
        )}
        {c.changed && (
          <details>
            <summary>It was changed or deleted since</summary>
            <p className="lines">{c.now?.text ?? "No text now."}</p>
            {c.now && <p className="hint">{c.now.images.length} pictures now.</p>}
          </details>
        )}
        <p className="hint">
          {c.gallery && <Link href={`/admin/tenants/${c.gallery.id}`}>{c.gallery.name}</Link>}
          {c.gallery && " · "}
          {!c.url ? "Only the two sides of the conversation can read it" : c.now?.public ? <a href={c.url}>Open the public page</a> : "Not public now"}
          {c.limit?.effect && ` · ${EFFECT[c.limit.effect]}`}
          {c.limit?.label && ` · Label: ${LABELS[c.limit.label]}`}
        </p>
      </section>

      {c.status === "open" && (
        <section className="card stack" aria-labelledby="decide">
          <h2 id="decide">Decide</h2>
          {c.type !== "comment" && c.type !== "message" && <p>Nudity in art is allowed. Take down a nude only when the person did not agree to it or a child is shown.</p>}
          <ActionForm action={decideCase.bind(null, c.id)}>
            <div className="field">
            <fieldset className="plain">
              <legend className="visually-hidden">Decision</legend>
              {c.allowed.map((o) => (
                <label key={o} className="check choice">
                  <input type="radio" name="outcome" value={o} required /> {CHOICE[o]}
                </label>
              ))}
            </fieldset>
            </div>
            {c.allowed.includes("label") && (
              <div className="field">
                <label htmlFor="label">Label</label>
                <select id="label" name="label" defaultValue="">
                  <option value="">None</option>
                  {Object.entries(LABELS).map(([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="field">
              <label htmlFor="note">Reason, the owner will read it</label>
              <textarea id="note" name="note" rows={3} maxLength={2000} />
            </div>
            <div className="field">
              <label className="check">
                <input type="checkbox" name="silent" /> The law forbids telling the owner
              </label>
            </div>
            <button type="submit">Decide</button>
          </ActionForm>
          {c.type === "gallery" && <p className="hint">Taking a gallery down hides all its public pages. Its people can still work. To stop that too, suspend it from its own page.</p>}
        </section>
      )}

      {c.decision && (
        <section className="card stack" aria-labelledby="decision">
          <h2 id="decision">{OUTCOMES[c.decision.outcome]}</h2>
          <p className="hint">
            {c.decision.by}, {when(c.decision.at)}
            {!c.decision.notify && " · The owner was not told"}
          </p>
          {c.decision.note && <p className="lines">{c.decision.note}</p>}
          {c.status === "actioned" && (
            <details>
              <summary>Take the decision back</summary>
              <ReviewForm id={c.id} outcome="restored" button="Put it back" />
            </details>
          )}
        </section>
      )}

      {c.appeal && (
        <section className="card stack" aria-labelledby="appeal">
          <h2 id="appeal">Appeal</h2>
          <p className="hint">{when(c.appeal.at)}</p>
          <p className="lines">{c.appeal.text}</p>
          {c.appeal.review ? (
            <p>
              <strong>{c.appeal.review === "upheld" ? "Decision kept" : "Put back"}</strong> <span className="hint">by {c.appeal.by}</span>
              <br />
              {c.appeal.note}
            </p>
          ) : c.decision?.mine ? (
            <p>You made the decision, so someone else has to answer the appeal.</p>
          ) : (
            <div className="claims">
              <ReviewForm id={c.id} outcome="upheld" button="Keep the decision" />
              <ReviewForm id={c.id} outcome="restored" button="Put it back" />
            </div>
          )}
        </section>
      )}

      {c.reports.length + c.tickets.length > 0 && (
        <section aria-labelledby="reports">
          <h2 id="reports">Reports</h2>
          <ul className="timeline">
            {c.tickets.map((t) => (
              <li key={t.id}>
                <Link href={`/admin/grievances/${t.id}`}>Complaint {t.number}</Link> <span className="hint">{when(t.at)}</span>
              </li>
            ))}
            {c.reports.map((r, i) => (
              <li key={i}>
                <strong>{r.name}</strong>: {r.reason} <span className="hint">{when(r.at)}</span>
                <br />
                <span className="hint">{r.reports ? `Reported ${r.reports} other ${r.reports === 1 ? "thing" : "things"}, we acted on ${r.agreed}` : "First report"}</span>
                {r.note && <p className="lines">{r.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="record">
        <h2 id="record">The owner&apos;s record</h2>
        <p>{c.before ? `${c.before} ${c.before === 1 ? "decision" : "decisions"} against them in the last 90 days.` : "Nothing against them in the last 90 days."}</p>
        {c.others.length > 0 && (
          <ul className="timeline">
            {c.others.map((o) => (
              <li key={o.id}>
                <Link href={`/admin/moderation/${o.id}`}>{o.title}</Link>: {OUTCOMES[o.outcome]}
                {o.review === "restored" && ", then put back"} <span className="hint">{`${o.reason}, ${when(o.decided_at)}`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="log">
        <h2 id="log">Log</h2>
        <ul className="timeline">
          <li>
            {{ screen: "Held by the automatic check", report: "First reported", grievance: "Complaint received" }[c.source]} <span className="hint">{when(c.created_at)}</span>
          </li>
          {c.history.map((h, i) => (
            <li key={i}>
              {ACTIONS[h.action] ?? h.action} by {h.by} <span className="hint">{when(h.at)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function ReviewForm({ id, outcome, button }: { id: string; outcome: "upheld" | "restored"; button: string }) {
  return (
    <ActionForm action={reviewCase.bind(null, id, outcome)}>
      <div className="field">
        <label htmlFor={`note-${outcome}`}>Reason, the owner will read it</label>
        <textarea id={`note-${outcome}`} name="note" rows={3} maxLength={2000} required />
      </div>
      <button type="submit" className={outcome === "upheld" ? undefined : "button-quiet"}>
        {button}
      </button>
    </ActionForm>
  );
}
