import type { Metadata } from "next";
import Link from "next/link";
import { api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { when } from "../inbox/enquiry";
import { decide } from "./actions";
import type { Action } from "./ask";

export const metadata: Metadata = { title: "Approvals · Gallery OS" };

export interface Approval {
  id: string;
  action: Action | "payout" | "bank_details";
  entity: "invoice" | "offer" | "payment" | "artwork" | "user" | "payout" | "payee";
  entity_id: string;
  summary: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "expired" | "cancelled";
  decision_note: string | null;
  single_approver: boolean;
  requested_at: string;
  requested_by: string;
  decided_by: string | null;
  expires_at: string;
  mine: boolean;
  can_decide: boolean;
}

const LINKS = { invoice: "/app/invoices", offer: "/app/offers", payment: "/app/payments", artwork: "/app/inventory", payout: "/app/payouts", payee: "/app/payouts/to" };
const link = (a: Approval) => (a.entity === "user" ? "/app/settings/data" : `${LINKS[a.entity]}/${a.entity_id}`);
const ANSWERS = { pending: "Waiting", approved: "Approved", rejected: "Rejected", expired: "Ran out", cancelled: "Withdrawn" };

/** S-DSH-05 approvals inbox. */
export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ closed?: string }> }) {
  const closed = Boolean((await searchParams).closed);
  const { gallery } = await getContext();
  const { approvals } = await api<{ approvals: Approval[] }>(`/v1/approvals${closed ? "?closed=1" : ""}`, { tenant: gallery!.id });

  return (
    <>
      <h1>Approvals</h1>
      <p>{closed ? <Link href="/app/approvals">See what is waiting</Link> : <Link href="/app/approvals?closed=1">See past requests</Link>}</p>
      {approvals.length === 0 && (
        <section className="card">
          <p>{closed ? "No past requests." : "Nothing is waiting. Refunds, credit notes, discounts and other steps that need a second person appear here."}</p>
        </section>
      )}
      {approvals.map((a) => (
        <section key={a.id} className="card stack" aria-labelledby={a.id}>
          <h2 id={a.id}>
            <Link href={link(a)}>{a.summary}</Link>
          </h2>
          <p>
            {a.mine ? "You asked" : `${a.requested_by} asked`}: {a.reason}
          </p>
          <p className="hint">
            {when(a.requested_at)}
            {a.status === "pending" ? ` · closes ${when(a.expires_at)}` : ` · ${ANSWERS[a.status]}${a.decided_by ? ` by ${a.decided_by}` : ""}`}
            {a.single_approver && ", the gallery's only approver"}
            {a.decision_note && `: ${a.decision_note}`}
          </p>
          {a.status === "pending" && (
            <ActionForm action={decide.bind(null, a.id)}>
              {a.can_decide && (
                <div className="field">
                  <label htmlFor={`note-${a.id}`}>Note (needed to reject)</label>
                  <input id={`note-${a.id}`} name="note" maxLength={500} />
                </div>
              )}
              <div className="row-actions">
                {a.can_decide && (
                  <>
                    <button type="submit" name="do" value="approve">
                      Approve
                    </button>
                    <button type="submit" name="do" value="reject" className="button-quiet">
                      Reject
                    </button>
                  </>
                )}
                {a.mine && (
                  <button type="submit" name="do" value="cancel" className="button-quiet">
                    Withdraw
                  </button>
                )}
              </div>
            </ActionForm>
          )}
        </section>
      ))}
    </>
  );
}
