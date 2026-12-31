import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, staff, when } from "../../../../lib/admin";
import { DOCUMENTS } from "../../../../lib/verification";
import { ActionForm } from "../../../app/action-form";
import { addNote, removeListing, reverseClaim, splitClaim } from "../../actions";
import { BusinessFacts, DecisionForm, type Business } from "../../verification/review";
import { ListingFields } from "../fields";

export const metadata: Metadata = { title: "Claim · Admin" };

interface Listing {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  website: string | null;
  address: string | null;
  state: string;
  removed_at: string | null;
  claims: {
    id: string;
    tenant_id: string;
    gallery: string;
    account_since: string;
    claimant_email: string | null;
    domain_proof: boolean;
    status: string;
    note: string | null;
    answer: string | null;
    submitted_at: string;
    decided_at: string | null;
    reviewer: string | null;
    reversible_until: string | null;
    business: Business;
    documents: { id: string; kind: string; file_name: string; kept: boolean }[];
  }[];
  removals: { email: string | null; reason: string | null; created_at: string; closed_at: string | null }[];
  notes: { body: string; at: string; by: string | null }[];
  checks: Record<string, string>;
}

const STATUS: Record<string, string> = { waiting: "Waiting", more_info: "Asked for more proof", approved: "Has the listing", rejected: "Not approved", reversed: "Transfer reversed" };

/** S-ADM-03: every claim on one listing side by side, the contact log, and the decision. */
export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const [l, me] = await Promise.all([adminApi<Listing>(`/claims/listings/${encodeURIComponent((await params).id)}`), staff()]);
  const mayOpen = me.roles.some((r) => r === "VER" || r === "PSA");
  const open = l.claims.filter((c) => c.status === "waiting" || c.status === "more_info");
  const free = l.state === "unclaimed" && !l.removed_at;
  return (
    <>
      <p className="hint">
        <Link href="/admin/claims">Claims and disputes</Link>
      </p>
      <h1>{l.name}</h1>
      <p className="lines">{[l.address, l.city, l.website].filter(Boolean).join("\n")}</p>
      <p className="hint">{l.removed_at ? `Removed ${when(l.removed_at)}` : free ? <Link href={`/g/${l.slug}`}>Unclaimed listing</Link> : `Run by a gallery (${l.state.replace("_", " ")})`}</p>
      {open.length + (free ? 0 : 1) > 1 && open.length > 0 && <p className="banner banner-warn">Dispute: more than one gallery says this is theirs. Hear both sides before you decide.</p>}

      <div className="claims">
        {l.claims.map((c) => (
          <article key={c.id} className="card stack" aria-labelledby={c.id}>
            <h2 id={c.id}>{c.gallery}</h2>
            <p>
              <strong>{STATUS[c.status]}</strong>{" "}
              <span className="hint">
                sent {when(c.submitted_at)}
                {c.decided_at && `, answered ${when(c.decided_at)}`}
                {c.reviewer && ` by ${c.reviewer}`}
              </span>
            </p>
            <dl className="facts">
              <dt>Signed in as</dt>
              <dd className="wrap">{c.claimant_email ?? "No email"}</dd>
              <dt>Website email</dt>
              <dd>{c.domain_proof ? "Yes, on the listing's website address" : "No"}</dd>
              <dt>Account since</dt>
              <dd>{when(c.account_since)}</dd>
              <dt>Documents</dt>
              <dd>
                {c.documents.length === 0 && "None"}
                {c.documents.map((d) => (
                  <div key={d.id} className="wrap">
                    {d.kept && mayOpen ? (
                      <a href={`/admin/verification/documents/${d.id}`} target="_blank" rel="noreferrer">
                        {DOCUMENTS[d.kind]}
                      </a>
                    ) : (
                      `${DOCUMENTS[d.kind]}${d.kept ? "" : " (deleted)"}`
                    )}{" "}
                    <span className="hint">{d.file_name}</span>
                  </div>
                ))}
              </dd>
            </dl>
            {c.note && <p className="lines">From the gallery: {c.note}</p>}
            {c.answer && <p className="lines">Our answer: {c.answer}</p>}
            <BusinessFacts business={c.business} id={c.id} />
            {(c.status === "waiting" || c.status === "more_info") && (
              <>
                <DecisionForm path={`/claims/${c.id}`} checks={l.checks} askMore id={c.id} approve="Give them the listing" />
                <details>
                  <summary>Both are real galleries: give this one a listing of its own</summary>
                  <ActionForm action={splitClaim.bind(null, c.id)}>
                    <ListingFields id={c.id} />
                    <button type="submit" className="button-quiet">
                      Split
                    </button>
                  </ActionForm>
                </details>
              </>
            )}
            {c.reversible_until && (
              <details>
                <summary>Reverse this transfer (until {when(c.reversible_until)})</summary>
                <ActionForm action={reverseClaim.bind(null, c.id)}>
                  <div className="field">
                    <label htmlFor={`reverse-${c.id}`}>Reason, the gallery will read it</label>
                    <textarea id={`reverse-${c.id}`} name="note" rows={3} maxLength={2000} required />
                  </div>
                  <p>The listing becomes unclaimed again. What the gallery changed on it is lost, and its earlier draft comes back.</p>
                  <button type="submit">Reverse</button>
                </ActionForm>
              </details>
            )}
          </article>
        ))}
      </div>

      {l.removals.length > 0 && (
        <section aria-labelledby="removals">
          <h2 id="removals">Removal requests</h2>
          <ul className="timeline">
            {l.removals.map((r, i) => (
              <li key={i}>
                {when(r.created_at)} <span className="hint wrap">{r.email ?? "no email"}{r.closed_at && ", closed"}</span>
                {r.reason && <p className="lines">{r.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {free && (
        <section className="card stack" aria-labelledby="remove">
          <h2 id="remove">Remove the listing</h2>
          <p>Its page goes away for good, open claims are turned down, and the same gallery cannot be added again by mistake.</p>
          <ActionForm action={removeListing.bind(null, l.id)}>
            <div className="field">
              <label htmlFor="reason">Reason, for our own record</label>
              <input id="reason" name="reason" maxLength={1000} required />
            </div>
            <button type="submit" className="button-quiet">
              Remove
            </button>
          </ActionForm>
        </section>
      )}
      <section className="card stack" aria-labelledby="log">
        <h2 id="log">Contact log</h2>
        <ul className="timeline">
          {l.notes.map((n, i) => (
            <li key={i}>
              <span className="hint">
                {when(n.at)}
                {n.by && `, ${n.by}`}
              </span>
              <p className="lines">{n.body}</p>
            </li>
          ))}
        </ul>
        <ActionForm action={addNote.bind(null, l.id)}>
          <div className="field">
            <label htmlFor="body">Who you spoke to and what they said</label>
            <textarea id="body" name="body" rows={3} maxLength={2000} required />
          </div>
          <button type="submit" className="button-quiet">
            Add to the log
          </button>
        </ActionForm>
      </section>
    </>
  );
}
