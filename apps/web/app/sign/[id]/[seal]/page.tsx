import type { Metadata } from "next";
import { ActionForm } from "../../../app/action-form";
import type { AgreementText } from "../../../app/(shell)/consignments/agreement";
import { AgreementDocument } from "../../../app/(shell)/consignments/document";
import { PrintButton } from "../../../app/(shell)/invoices/[id]/print-button";
import { day } from "../../../app/(shell)/invoices/invoice";
import { decline, sign } from "./actions";

export const metadata: Metadata = { title: "Consignment agreement", robots: { index: false }, referrer: "no-referrer" };

interface Signing {
  state: string;
  document: AgreementText;
  sha256: string;
  party_name: string;
  signed_at: string | null;
  signed_name: string | null;
  signed_method: string | null;
  ended_at: string | null;
}

/** S-CSG-02, the other side: reads, signs or declines by the private link from the email, without an account. */
export default async function SignPage({ params }: { params: Promise<{ id: string; seal: string }> }) {
  const { id, seal } = await params;
  const res = await fetch(`${process.env.API_URL}/v1/sign/${encodeURIComponent(id)}/${encodeURIComponent(seal)}`, { cache: "no-store" });
  if (res.status === 404 || res.status === 400) {
    return (
      <main className="narrow">
        <h1>This link no longer works</h1>
        <p>The gallery may have changed the agreement. Look for a newer email from them, or ask them to send it again.</p>
      </main>
    );
  }
  if (!res.ok) throw new Error(`sign: API returned ${res.status}`);
  const a = (await res.json()) as Signing;

  return (
    <main className="signing">
      <div className="no-print">
        <h1>
          {a.document.gallery.name} and {a.party_name}
        </h1>
        {a.signed_at && (
          <p className="banner" role="status">
            Signed by {a.signed_name} on {day(a.signed_at)}.{a.ended_at && ` It ended or was replaced on ${day(a.ended_at)}.`} Keep this link: it always opens this copy.
          </p>
        )}
        {a.state === "declined" && <p className="banner" role="status">You declined this agreement. The gallery knows why and can send you a new one.</p>}
        {a.state === "lapsed" && <p className="banner banner-warn">This link was for 30 days and has expired. Ask the gallery to send the agreement again.</p>}
        {a.state === "sent" && <p>Read the whole agreement. You can sign or decline it below.</p>}
        <p>
          <PrintButton />
        </p>
      </div>
      <AgreementDocument text={a.document} signature={a} />
      {a.state === "sent" && (
        <div className="no-print">
          <section className="card" aria-labelledby="sign">
            <h2 id="sign">Sign</h2>
            <ActionForm action={sign.bind(null, id, seal, a.sha256)}>
              <div className="field">
                <label htmlFor="name">Your full name, as your signature</label>
                <input id="name" name="name" required maxLength={200} autoComplete="name" />
              </div>
              <div className="field choices">
                <label>
                  <input type="checkbox" name="agree" value="yes" required /> I am {a.party_name}, or may sign for them. I have read this agreement and agree to it.
                </label>
              </div>
              <button type="submit">Sign the agreement</button>
              <p className="hint">We keep your name, the time, the kind of device and a fingerprint of the wording as proof.</p>
            </ActionForm>
          </section>
          <details>
            <summary>I do not want to sign this</summary>
            <ActionForm action={decline.bind(null, id, seal)}>
              <div className="field">
                <label htmlFor="reason">What should change?</label>
                <textarea id="reason" name="reason" rows={3} required maxLength={1000} />
              </div>
              <button type="submit" className="button-quiet">
                Decline
              </button>
            </ActionForm>
          </details>
        </div>
      )}
    </main>
  );
}
