import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, when } from "../../../../lib/admin";
import { DOCUMENTS } from "../../../../lib/verification";
import { ActionForm } from "../../../app/action-form";
import { takeRequest } from "../../actions";
import { LEVELS } from "../../tenants/tenant";
import { BusinessFacts, DecisionForm, PastDecisions, type Business, type Past } from "../review";

export const metadata: Metadata = { title: "Documents · Admin" };

interface Request {
  id: string;
  tenant_id: string;
  name: string;
  level: number;
  status: string;
  note: string | null;
  submitted_at: string;
  reviewer: string | null;
  first_by: string | null;
  first_is_me: boolean;
  documents: { id: string; kind: string; file_name: string; created_at: string; kept: boolean }[];
  business: Business;
  history: Past[];
  checks: Record<string, string>;
}

/** S-ADM-02 for a gallery's documents. */
export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const r = await adminApi<Request>(`/verification/${encodeURIComponent((await params).id)}`);
  const open = r.status === "waiting" || r.status === "in_review";
  return (
    <>
      <p className="hint">
        <Link href="/admin/verification">Verification</Link>
      </p>
      <h1>
        {r.name}: {LEVELS[r.level]}
      </h1>
      <p className="hint">
        Sent {when(r.submitted_at)}
        {r.reviewer && ` · With ${r.reviewer}`}
      </p>
      {r.first_by && open && <p className="banner">{r.first_is_me ? "You gave the first approval. Someone else has to give the second." : `${r.first_by} gave the first approval. Yours is the second.`}</p>}
      {r.status === "waiting" && !r.first_is_me && (
        <ActionForm action={takeRequest.bind(null, r.id)}>
          <button type="submit" className="button-quiet">
            Start checking
          </button>
        </ActionForm>
      )}
      <section className="card stack" aria-labelledby="documents">
        <h2 id="documents">Documents</h2>
        <ul className="plain-list">
          {r.documents.map((d) => (
            <li key={d.id}>
              {d.kept ? (
                <a href={`/admin/verification/documents/${d.id}`} target="_blank" rel="noreferrer">
                  {DOCUMENTS[d.kind]}
                </a>
              ) : (
                `${DOCUMENTS[d.kind]} (deleted)`
              )}{" "}
              <span className="hint wrap">
                {d.file_name}, {when(d.created_at)}
              </span>
            </li>
          ))}
        </ul>
        <p className="hint">Every opening is recorded.</p>
        {r.note && <p className="lines">From the gallery: {r.note}</p>}
      </section>
      <BusinessFacts business={r.business} />
      {open && !r.first_is_me && <DecisionForm path={`/verification/${r.id}`} checks={r.checks} askMore />}
      <PastDecisions history={r.history} />
    </>
  );
}
