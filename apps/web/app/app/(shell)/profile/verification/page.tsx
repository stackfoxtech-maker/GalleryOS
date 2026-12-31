import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DOCUMENTS } from "../../../../../lib/verification";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { addDocument, removeDocument, submitVerification } from "./actions";

export const metadata: Metadata = { title: "Verification · Gallery OS" };

interface Verification {
  level: number;
  next: number;
  request: { level: number; status: string; answer: string | null; submitted_at: string | null } | null;
  documents: { id: string; kind: string; file_name: string }[];
  missing: string[];
}

const LEVELS = ["Listed", "Claimed", "Verified gallery", "Trusted seller"];
const STATUS: Record<string, string> = {
  waiting: "Sent. We will email you when it is checked.",
  in_review: "Someone is checking your documents now.",
  more_info: "We need something more. Answer within 30 days.",
  rejected: "Your last request was not approved. You can send new documents.",
  expired: "Your last request ended because we did not hear back. You can send new documents.",
};

/** S-MKT-04 "Unverified: badge steps shown"; §11.2 the gallery sends its documents. */
export default async function VerificationPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("settings.org.write")) redirect("/app");
  const v = await api<Verification>("/v1/verification", { tenant: gallery.id });
  const status = v.request?.status;
  const locked = status === "waiting" || status === "in_review";
  const shown = v.request?.level === v.next && !["rejected", "expired"].includes(status ?? "") ? v.documents : [];

  return (
    <>
      <p className="hint">
        <Link href="/app/profile">Public profile</Link>
      </p>
      <h1>Verification</h1>
      <section className="card stack" aria-labelledby="level">
        <h2 id="level">{LEVELS[v.level]}</h2>
        {v.level < 3 ? (
          <p>
            Next: <strong>{LEVELS[v.next]}</strong>. {v.next === 2 ? "Shows a badge on your public pages. Send a GST, Udyam or incorporation certificate and a proof of address." : "Needs a bank document, the signed seller terms and at least 3 completed sales."}
          </p>
        ) : (
          <p>This is the highest level.</p>
        )}
        {status && STATUS[status] && <p className={status === "more_info" ? "banner banner-warn" : undefined}>{STATUS[status]}</p>}
        {v.request?.answer && status !== "approved" && <p className="lines">{v.request.answer}</p>}
      </section>
      {(v.level < 3 || shown.length > 0) && (
        <section className="card stack" aria-labelledby="documents">
          <h2 id="documents">Documents</h2>
          <p className="hint">Stored encrypted. Only the people who check galleries can open them, and they are deleted after the check has been on record long enough.</p>
          {shown.length > 0 && (
            <ul className="plain-list">
              {shown.map((d) => (
                <li key={d.id} className="row-actions">
                  <span className="grow wrap">
                    <strong>{DOCUMENTS[d.kind]}</strong> <span className="hint">{d.file_name}</span>
                  </span>
                  {!locked && (
                    <ActionForm action={removeDocument.bind(null, d.id)}>
                      <button type="submit" className="button-quiet" aria-label={`Remove ${d.file_name}`}>
                        Remove
                      </button>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!locked && (
            <>
              <ActionForm action={addDocument}>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="kind">Document</label>
                    <select id="kind" name="kind">
                      {Object.entries(DOCUMENTS)
                        .filter(([k]) => (v.next === 2 ? k !== "bank" && k !== "terms" : true))
                        .map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="file">File (PDF, JPEG or PNG, up to 3 MB)</label>
                    <input id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" required />
                  </div>
                </div>
                <button type="submit" className="button-quiet">
                  Add
                </button>
              </ActionForm>
              {v.missing.length > 0 ? (
                <p>Still to add: {v.missing.join(", ")}.</p>
              ) : (
                <ActionForm action={submitVerification}>
                  <div className="field">
                    <label htmlFor="note">Anything we should know (optional)</label>
                    <textarea id="note" name="note" rows={3} maxLength={2000} />
                  </div>
                  <button type="submit">Send for checking</button>
                </ActionForm>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
