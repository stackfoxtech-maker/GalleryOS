import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DOCUMENTS } from "../../../../../lib/verification";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { Documents } from "../../../documents";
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
          <Documents
            documents={shown}
            kinds={Object.keys(DOCUMENTS).filter((k) => v.next === 3 || (k !== "bank" && k !== "terms"))}
            add={locked ? undefined : addDocument}
            remove={(id) => removeDocument.bind(null, id)}
          />
          {!locked &&
            (v.missing.length > 0 ? (
              <p>Still to add: {v.missing.join(", ")}.</p>
            ) : (
              <ActionForm action={submitVerification}>
                <div className="field">
                  <label htmlFor="note">Anything we should know (optional)</label>
                  <textarea id="note" name="note" rows={3} maxLength={2000} />
                </div>
                <button type="submit">Send for checking</button>
              </ActionForm>
            ))}
        </section>
      )}
    </>
  );
}
