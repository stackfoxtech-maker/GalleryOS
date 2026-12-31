import Link from "next/link";
import { when } from "../../../lib/admin";
import { ActionForm } from "../../app/action-form";
import { decide } from "../actions";

export interface Business {
  legal_name: string | null;
  pan: string | null;
  completed_sales: number;
  locations: { name: string; address: string | null; gstin: string | null }[];
  signals: { signal: string; gallery: string; id: string | null }[];
}
export interface Past {
  subject: string;
  outcome: string;
  note: string | null;
  rule_version: string;
  at: string;
  by: string | null;
}

const OUTCOME: Record<string, string> = { approved: "Approved", first_approval: "First approval", more_info: "Asked for more", rejected: "Not approved", split: "Given its own listing", reversed: "Transfer reversed" };
const SUBJECT: Record<string, string> = { listing: "listing", level_2: "verified gallery", level_3: "trusted seller", claim: "claim to a listing" };

export function BusinessFacts({ business: b, id = "" }: { business: Business; id?: string }) {
  return (
    <section className="card stack" aria-labelledby={`business${id}`}>
      <h2 id={`business${id}`}>Registered details</h2>
      <dl className="facts">
        <dt>Legal name</dt>
        <dd>{b.legal_name ?? "Not given"}</dd>
        <dt>PAN</dt>
        <dd>{b.pan ?? "Not given"}</dd>
        <dt>Completed sales</dt>
        <dd>{b.completed_sales}</dd>
      </dl>
      <ul className="plain-list">
        {b.locations.map((l, i) => (
          <li key={i}>
            <strong>{l.name}</strong>: {l.address ?? "no address"} · GSTIN {l.gstin ?? "not given"}
          </li>
        ))}
      </ul>
      {b.signals.length > 0 && (
        <div className="banner banner-warn">
          <strong>Look closer</strong>
          <ul>
            {b.signals.map((s, i) => (
              <li key={i}>
                {s.signal}: {s.id ? <Link href={`/admin/tenants/${s.id}`}>{s.gallery}</Link> : `${s.gallery} (unclaimed listing)`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** The checklist and the answer. Approving needs every tick; anything else needs a reason. `id` tells two on one page apart. */
export function DecisionForm({ path, checks, version, askMore, id = "", approve = "Approve" }: { path: string; checks: Record<string, string>; version?: number; askMore: boolean; id?: string; approve?: string }) {
  return (
    <section className="card stack" aria-labelledby={`decision${id}`}>
      <h2 id={`decision${id}`}>Decision</h2>
      <ActionForm action={decide.bind(null, path)}>
        {version !== undefined && <input type="hidden" name="version" value={version} />}
        <fieldset className="field">
          <legend>Checks</legend>
          {Object.entries(checks).map(([key, label]) => (
            <div key={key} className="choices">
              <label>
                <input type="checkbox" name="checks" value={key} /> {label}
              </label>
            </div>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor={`note${id}`}>What the gallery should do (needed unless you approve)</label>
          <textarea id={`note${id}`} name="note" rows={3} maxLength={2000} />
        </div>
        <p className="row-actions">
          <button type="submit" name="outcome" value="approved">
            {approve}
          </button>
          {askMore && (
            <button type="submit" name="outcome" value="more_info" className="button-quiet">
              Ask for more
            </button>
          )}
          <button type="submit" name="outcome" value="rejected" className="button-quiet">
            Do not approve
          </button>
        </p>
      </ActionForm>
    </section>
  );
}

export function PastDecisions({ history }: { history: Past[] }) {
  if (!history.length) return null;
  return (
    <section aria-labelledby="past">
      <h2 id="past">Earlier decisions</h2>
      <ul className="timeline">
        {history.map((h, i) => (
          <li key={i}>
            <strong>{OUTCOME[h.outcome]}</strong>, {SUBJECT[h.subject]}{" "}
            <span className="hint">
              {when(h.at)}
              {h.by && `, ${h.by}`} · rules {h.rule_version}
            </span>
            {h.note && <p className="lines">{h.note}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
