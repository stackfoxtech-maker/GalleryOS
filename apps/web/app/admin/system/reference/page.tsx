import type { Metadata } from "next";
import { adminApi, when } from "../../../../lib/admin";
import { ActionForm } from "../../../app/action-form";
import { decideChange, propose } from "../actions";
import { Tabs } from "../tabs";

export const metadata: Metadata = { title: "Reference data · Admin" };

type Kind = "legal_limit" | "tax_rate" | "art_treasure";
interface Dated {
  effective_from: string;
  future: boolean;
}
interface Change {
  id: string;
  kind: Kind;
  key: string;
  name: string | null;
  value: number;
  effective_from: string;
  source: string;
  state: "draft" | "active" | "rejected" | "withdrawn";
  proposed_by: string;
  mine: boolean;
  proposed_at: string;
  decided_by: string | null;
  decided_at: string | null;
}
interface Reference {
  limits: (Dated & { code: string; value_minor: number; source: string })[];
  rates: (Dated & { hsn: string; description: string; rate_bps: number })[];
  treasures: (Dated & { name: string; listed: boolean; source: string })[];
  changes: Change[];
}

const LIMITS: Record<string, string> = {
  cash_receipt_limit: "Cash from one buyer in a day, refused from",
  pan_required_above: "The buyer's PAN is needed above",
  resale_share_above: "Resales are flagged for resale share above",
  b2cl_above: "GSTR-1 lists sales to consumers in other states one by one above",
};
const STATES = { draft: "Waiting", active: "Approved", rejected: "Rejected", withdrawn: "Taken back" };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const rupees = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN")}`;
const change = (c: Change) =>
  c.kind === "legal_limit" ? `${LIMITS[c.key] ?? c.key}: ${rupees(c.value)}` : c.kind === "tax_rate" ? `HSN ${c.key}, ${c.name}: ${c.value / 100}%` : `${c.key}: ${c.value ? "works cannot be exported" : "no longer listed"}`;

function When({ kind }: { kind: Kind }) {
  return (
    <>
      <div className="field">
        <label htmlFor={`${kind}-from`}>From</label>
        <input id={`${kind}-from`} name="effective_from" type="date" required />
      </div>
      <div className="field">
        <label htmlFor={`${kind}-source`}>Where it is written</label>
        <input id={`${kind}-source`} name="source" maxLength={300} placeholder="Notification, section, who confirmed it" required />
      </div>
      <button type="submit">Propose</button>
    </>
  );
}

/** S-ADM-10: tax and law facts, each from a day on. One admin proposes, another approves. */
export default async function ReferencePage() {
  const { limits, rates, treasures, changes } = await adminApi<Reference>("/system/reference");
  const waiting = changes.filter((c) => c.state === "draft");
  const from = (r: Dated) => (
    <td data-label="From: ">
      {day(r.effective_from)}
      {r.future && " (to come)"}
    </td>
  );
  return (
    <>
      <h1>System</h1>
      <Tabs at="/admin/system/reference" />
      <p>What is in force is never rewritten: a change starts on a later day. An accountant or a lawyer should confirm each one first.</p>

      <section className="stack" aria-labelledby="waiting">
        <h2 id="waiting">Waiting for a second person</h2>
        {waiting.length === 0 && <p className="hint">Nothing.</p>}
        {waiting.map((c) => (
          <div key={c.id} className="card stack">
            <p>
              <strong>{change(c)}</strong>, from {day(c.effective_from)}
              <br />
              <span className="hint">
                {c.source}. Proposed by {c.mine ? "you" : c.proposed_by}, {when(c.proposed_at)}
              </span>
            </p>
            <div className="row-actions">
              {!c.mine && (
                <ActionForm action={decideChange.bind(null, c.id, true)}>
                  <button type="submit">Approve</button>
                </ActionForm>
              )}
              <ActionForm action={decideChange.bind(null, c.id, false)}>
                <button type="submit" className="button-quiet">
                  {c.mine ? "Take back" : "Reject"}
                </button>
              </ActionForm>
            </div>
          </div>
        ))}
      </section>

      <section className="stack" aria-labelledby="limits">
        <h2 id="limits">Legal limits</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Limit</th>
              <th scope="col">Amount</th>
              <th scope="col">From</th>
            </tr>
          </thead>
          <tbody>
            {limits.map((l) => (
              <tr key={l.code + l.effective_from}>
                <td>
                  {LIMITS[l.code] ?? l.code}
                  <br />
                  <span className="hint">{l.source}</span>
                </td>
                <td data-label="Amount: ">{rupees(l.value_minor)}</td>
                {from(l)}
              </tr>
            ))}
          </tbody>
        </table>
        <details>
          <summary>Propose a new limit</summary>
          <ActionForm action={propose.bind(null, "legal_limit")}>
            <div className="field">
              <label htmlFor="limit-key">Limit</label>
              <select id="limit-key" name="key">
                {Object.entries(LIMITS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="limit-value">Amount in rupees</label>
              <input id="limit-value" name="value" inputMode="decimal" required />
            </div>
            <When kind="legal_limit" />
          </ActionForm>
        </details>
      </section>

      <section className="stack" aria-labelledby="rates">
        <h2 id="rates">HSN codes and GST rates</h2>
        <p className="hint">Suggestions: a gallery confirms each one with its accountant before it is used. A new rate is offered to every gallery that has another one.</p>
        <table>
          <thead>
            <tr>
              <th scope="col">HSN</th>
              <th scope="col">Rate</th>
              <th scope="col">From</th>
            </tr>
          </thead>
          <tbody>
            {rates.map((r) => (
              <tr key={r.hsn + r.effective_from}>
                <td>
                  {r.hsn} <span className="hint">{r.description}</span>
                </td>
                <td data-label="Rate: ">{r.rate_bps / 100}%</td>
                {from(r)}
              </tr>
            ))}
          </tbody>
        </table>
        <details>
          <summary>Propose a rate</summary>
          <ActionForm action={propose.bind(null, "tax_rate")}>
            <div className="field">
              <label htmlFor="rate-key">HSN, 4 to 8 digits</label>
              <input id="rate-key" name="key" inputMode="numeric" pattern="\d{4,8}" required />
            </div>
            <div className="field">
              <label htmlFor="rate-name">What it is for</label>
              <input id="rate-name" name="name" maxLength={200} required />
            </div>
            <div className="field">
              <label htmlFor="rate-value">GST rate in %</label>
              <input id="rate-value" name="value" inputMode="decimal" required />
            </div>
            <When kind="tax_rate" />
          </ActionForm>
        </details>
      </section>

      <section className="stack" aria-labelledby="treasures">
        <h2 id="treasures">Artists whose works are art treasures</h2>
        <p className="hint">Their works cannot be invoiced as exports.</p>
        <table>
          <thead>
            <tr>
              <th scope="col">Artist</th>
              <th scope="col">State</th>
              <th scope="col">From</th>
            </tr>
          </thead>
          <tbody>
            {treasures.map((t) => (
              <tr key={t.name + t.effective_from}>
                <td>
                  {t.name}
                  <br />
                  <span className="hint">{t.source}</span>
                </td>
                <td data-label="State: ">{t.listed ? "Listed" : "No longer listed"}</td>
                {from(t)}
              </tr>
            ))}
          </tbody>
        </table>
        <details>
          <summary>Propose an artist</summary>
          <ActionForm action={propose.bind(null, "art_treasure")}>
            <div className="field">
              <label htmlFor="treasure-key">Artist&apos;s name</label>
              <input id="treasure-key" name="key" maxLength={200} required />
            </div>
            <div className="field">
              <label htmlFor="treasure-value">State</label>
              <select id="treasure-value" name="value">
                <option value="1">Listed: works cannot be exported</option>
                <option value="0">No longer listed</option>
              </select>
            </div>
            <When kind="art_treasure" />
          </ActionForm>
        </details>
      </section>

      <section className="stack" aria-labelledby="decided">
        <h2 id="decided">Decided</h2>
        <ul className="timeline">
          {changes
            .filter((c) => c.state !== "draft")
            .map((c) => (
              <li key={c.id}>
                <strong>{STATES[c.state]}</strong> {change(c)}, from {day(c.effective_from)}
                <br />
                <span className="hint">
                  Proposed by {c.proposed_by}, decided by {c.decided_by}, {when(c.decided_at!)}
                </span>
              </li>
            ))}
        </ul>
        {changes.length === waiting.length && <p className="hint">Nothing yet.</p>}
      </section>
    </>
  );
}
