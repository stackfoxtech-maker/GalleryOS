import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { STATUS_LABELS } from "../../inventory/artwork-fields";
import { PrintButton } from "../../invoices/[id]/print-button";
import { day } from "../../invoices/invoice";
import { endAgreement, followUp, signedOnPaper, takeBack } from "../actions";
import { STATE_LABELS, term, type DraftAgreement, type SentAgreement } from "../agreement";
import { AgreementDocument } from "../document";
import { Editor } from "./editor";

export const metadata: Metadata = { title: "Agreement · Gallery OS" };

/** S-CSG-02: a draft opens in the editor; after that the wording is fixed. */
export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("consignment.agreement.read")) redirect("/app");
  let a: DraftAgreement | SentAgreement;
  try {
    a = await api(`/v1/consignments/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    if (e instanceof ApiError && e.status === 403) redirect("/app/consignments");
    throw e;
  }
  const writes = gallery.permissions.includes("consignment.agreement.write");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();

  return (
    <>
      <div className="no-print">
        <p className="hint">
          <Link href="/app/consignments">Consignments</Link>
        </p>
        <h1>
          {a.reference} with {a.party_name}
        </h1>
        <p className="hint">
          {STATE_LABELS[a.state]} · {term(a)}
          {a.amends_id && (
            <>
              {" "}
              · follows <Link href={`/app/consignments/${a.amends_id}`}>{a.amends}</Link>
            </>
          )}
          {a.next_id && (
            <>
              {" "}
              · followed by <Link href={`/app/consignments/${a.next_id}`}>{a.next}</Link>
            </>
          )}
        </p>
        {a.status === "declined" && <p className="banner banner-warn">{a.party_name} declined it: {a.decline_reason}</p>}
        {a.status === "ended" && <p className="banner">Ended on {day(a.ended_at!)}: {a.ended_reason}</p>}
      </div>
      {a.document === null ? (
        writes ? <Editor draft={a} /> : <p>Someone is still writing this agreement.</p>
      ) : (
        <>
          <div className="no-print">
            {["sent", "declined"].includes(a.status) && writes && (
              <section className="card stack" aria-labelledby="signature">
                <h2 id="signature">Signature</h2>
                <p>
                  {a.party_email ? `${a.sent_by} emailed a signing link to ${a.party_email} on ${day(a.sent_at!)}.` : `${a.sent_by} finished the wording on ${day(a.sent_at!)}. Print it and have it signed.`}
                  {a.state === "lapsed" && " The link worked for 30 days and has expired: take the agreement back and send it again."}
                </p>
                {a.status === "sent" && (
                  <details open={!a.party_email}>
                    <summary>Signed on paper</summary>
                    <ActionForm action={signedOnPaper.bind(null, a.id)}>
                      <div className="grid-3">
                        <div className="field">
                          <label htmlFor="name">Who signed</label>
                          <input id="name" name="name" defaultValue={a.party_name} required maxLength={200} />
                        </div>
                        <div className="field">
                          <label htmlFor="day">Date beside the signature</label>
                          <input id="day" name="day" type="date" defaultValue={today} max={today} required />
                        </div>
                      </div>
                      <button type="submit">Record the signature</button>
                    </ActionForm>
                  </details>
                )}
                <ActionForm action={takeBack.bind(null, a.id)}>
                  <button type="submit" className="button-quiet">
                    Take it back to change it
                  </button>
                </ActionForm>
              </section>
            )}
            {["signed", "ended"].includes(a.status) && gallery.permissions.includes("consignment.challan.write") && (
              <p className="row-actions">
                {a.status === "signed" && (
                  <Link href={`/app/consignments/challans/new?${new URLSearchParams({ purpose: "inward:consignment", agreement: a.id })}`} className="button">
                    Record works arriving
                  </Link>
                )}
                <Link href={`/app/consignments/challans/new?${new URLSearchParams({ purpose: "outward:return", agreement: a.id })}`} className="button button-quiet">
                  Return works
                </Link>
              </p>
            )}
            {a.status === "signed" && (
              <section className="card stack" aria-labelledby="now">
                <h2 id="now">Works now</h2>
                <ul>
                  {a.works.map((w) => (
                    <li key={w.artwork_id}>
                      <Link href={`/app/inventory/${w.artwork_id}`}>{w.title}</Link>
                      <span className="hint">
                        {" "}
                        · {w.inventory_no} · {w.returned_on ? `Returned on ${day(w.returned_on)}` : STATUS_LABELS[w.status as keyof typeof STATUS_LABELS]}
                      </span>
                    </li>
                  ))}
                </ul>
                {writes && (
                  <>
                    <p>A signed agreement stays as it is. A change is an addendum: a new draft that takes over when it is signed.</p>
                    <ActionForm action={followUp.bind(null, a.id)} className="row-actions">
                      <button type="submit" name="do" value="addendum" className="button-quiet">
                        Make an addendum
                      </button>
                      <button type="submit" name="do" value="renewal" className="button-quiet">
                        Renew
                      </button>
                    </ActionForm>
                  </>
                )}
                {gallery.permissions.includes("consignment.agreement.end") && (
                  <details>
                    <summary>End it now</summary>
                    <p>Its works can no longer be sold. Sales already made are paid out as agreed.</p>
                    <ActionForm action={endAgreement.bind(null, a.id)}>
                      <div className="field">
                        <label htmlFor="reason">Why</label>
                        <input id="reason" name="reason" required maxLength={500} />
                      </div>
                      <button type="submit">End the agreement</button>
                    </ActionForm>
                  </details>
                )}
              </section>
            )}
            <p>
              <PrintButton />
            </p>
          </div>
          <AgreementDocument text={a.document} signature={{ ...a, sha256: a.document_sha256 }} />
        </>
      )}
    </>
  );
}
