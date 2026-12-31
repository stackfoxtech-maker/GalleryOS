import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { PrintButton } from "../../invoices/[id]/print-button";
import { day, money } from "../../invoices/invoice";
import { METHODS } from "../../payments/payment";
import { askAgain, cancelPayout, recordPaid } from "../actions";
import { STATUS, percent, type Payout } from "../payout";

export const metadata: Metadata = { title: "Statement · Gallery OS" };

const ENDED: Record<string, string> = { expired: "Nobody answered in time.", cancelled: "The request was withdrawn." };

export default async function PayoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app");
  let p: Payout;
  try {
    p = await api(`/v1/payouts/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    if (e instanceof ApiError && e.status === 403) redirect("/app");
    throw e;
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();
  const refused = p.status === "prepared" && !p.approval.waiting;

  return (
    <>
      <div className="no-print">
        <p className="hint">
          <Link href="/app/payouts">Payouts</Link> · <Link href={`/app/payouts/to/${p.payee_id}`}>{p.payee_name}</Link>
        </p>
        <h1>
          {p.number}, {p.payee_name}
        </h1>
        <p className="hint">
          {refused ? "Not approved" : STATUS[p.status]} · prepared by {p.prepared_by}
          {p.released_by && ` · released by ${p.released_by}`}
        </p>
        {p.status === "cancelled" && <p className="banner banner-warn">Cancelled: {p.cancelled_reason}. Its sales are due again.</p>}
        {(p.status === "prepared" || p.status === "released") && (
          <section className="card stack" aria-labelledby="next">
            <h2 id="next">{p.status === "released" ? `Pay ${money(p.net_minor)}` : refused ? "Not approved" : "Waiting for approval"}</h2>
            {refused && <p>{p.approval.status === "rejected" ? `${p.approval.by} rejected it: ${p.approval.note}` : ENDED[p.approval.status]}</p>}
            {p.status === "prepared" && !refused && (
              <p>
                Someone other than {p.mine ? "you" : p.prepared_by} approves it in <Link href="/app/approvals">Approvals</Link>, with a fresh sign-in.
              </p>
            )}
            {p.account ? (
              <dl className="facts">
                <dt>To</dt>
                <dd>{p.account.holder_name}</dd>
                <dt>Account</dt>
                <dd>{p.account.number}</dd>
                <dt>IFSC</dt>
                <dd>{p.account.ifsc}</dd>
              </dl>
            ) : (
              <p>There were no approved bank details when it was prepared, so pay it by cheque.</p>
            )}
            {p.status === "released" && p.prepares && (
              <ActionForm action={recordPaid.bind(null, p.id)}>
                <p>Make the transfer at your bank, then record it here.{p.payee_email && ` ${p.payee_name} gets the statement by email at ${p.payee_email}.`}</p>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="method">Method</label>
                    <select id="method" name="method" defaultValue={p.account ? "bank_transfer" : "cheque"}>
                      {(p.account ? (["bank_transfer", "netbanking", "upi", "cheque"] as const) : (["cheque"] as const)).map((m) => (
                        <option key={m} value={m}>
                          {METHODS[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="day">Day</label>
                    <input id="day" name="day" type="date" defaultValue={today} max={today} required />
                  </div>
                  <div className="field">
                    <label htmlFor="reference">UTR or cheque number</label>
                    <input id="reference" name="reference" maxLength={100} required />
                  </div>
                </div>
                <button type="submit">Record the payment</button>
              </ActionForm>
            )}
            {refused && p.mine && p.prepares && (
              <ActionForm action={askAgain.bind(null, p.id)}>
                <button type="submit" className="button-quiet">
                  Ask again
                </button>
              </ActionForm>
            )}
            <details open={refused}>
              <summary>Cancel this statement</summary>
              <ActionForm action={cancelPayout.bind(null, p.id)}>
                <p>The number stays used, and its sales are due again for a new statement.</p>
                <div className="field">
                  <label htmlFor="reason">Why</label>
                  <input id="reason" name="reason" required maxLength={500} />
                </div>
                <button type="submit" className="button-quiet">
                  Cancel it
                </button>
              </ActionForm>
            </details>
          </section>
        )}
        {p.status !== "cancelled" && (
          <p>
            <PrintButton />
          </p>
        )}
      </div>
      <Statement payout={p} />
    </>
  );
}

/** What the payee gets: every figure that leads to the amount, as the agreement says it is worked out. */
function Statement({ payout: p }: { payout: Payout }) {
  const sales = p.items.filter((i) => i.kind !== "adjustment");
  const others = p.items.filter((i) => i.kind === "adjustment");
  return (
    <article className="document" aria-label={`Statement ${p.number}`}>
      <header>
        <div>
          <h2>Statement of sales</h2>
          {p.status !== "paid" && <p className="hint">{p.status === "cancelled" ? "Cancelled" : "Not paid yet"}</p>}
        </div>
        <dl className="facts">
          <dt>Number</dt>
          <dd>{p.number}</dd>
          <dt>Date</dt>
          <dd>{day(p.prepared_at)}</dd>
          {p.paid_on && (
            <>
              <dt>Paid</dt>
              <dd>
                {day(p.paid_on)}, {METHODS[p.method as keyof typeof METHODS]} {p.reference}
              </dd>
            </>
          )}
        </dl>
      </header>
      <div className="parties">
        <section aria-label="From">
          <h3>From</h3>
          <p className="lines">
            <strong>{p.gallery_name}</strong>
            {"\n"}
            {p.gallery_address}
          </p>
          {p.gstin && <p>GSTIN {p.gstin}</p>}
        </section>
        <section aria-label="To">
          <h3>To</h3>
          <p className="lines">
            <strong>{p.payee_name}</strong>
            {"\n"}
            {p.payee_address}
          </p>
        </section>
      </div>
      <table>
        <caption className="visually-hidden">Sales on this statement</caption>
        <thead>
          <tr>
            <th scope="col">Work</th>
            <th scope="col">Price before GST</th>
            <th scope="col">Discount</th>
            <th scope="col">Share worked out on</th>
            <th scope="col">Share</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {sales.map((i) => (
            <tr key={i.position}>
              <td>
                {i.kind === "reversal" && <strong>Taken back, the buyer was refunded: </strong>}
                {i.description}
                <br />
                <span className="hint">
                  {i.invoice}, {day(i.sold_on!)}, agreement {i.agreement}
                </span>
              </td>
              <td data-label="Price before GST: ">{money(i.price_minor!)}</td>
              <td data-label="Discount: ">{i.discount_minor ? money(i.discount_minor) : "None"}</td>
              <td data-label="Share worked out on: ">{money(i.base_minor!)}</td>
              <td data-label="Share: ">{percent(i.share_bps!)}</td>
              <td data-label="Amount: ">{money(i.amount_minor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="facts">
        <dt>Shares</dt>
        <dd>{money(p.share_minor)}</dd>
        {others.map((i) => (
          <div key={i.position} style={{ display: "contents" }}>
            <dt>{i.description}</dt>
            <dd>{money(i.amount_minor)}</dd>
          </div>
        ))}
        {p.tds_minor > 0 && (
          <>
            <dt>
              Tax deducted at source, {percent(p.tds_bps)}, {p.tds_section}
            </dt>
            <dd>{money(-p.tds_minor)}</dd>
          </>
        )}
        <dt>
          <strong>{p.status === "paid" ? "Paid" : "To pay"}</strong>
        </dt>
        <dd>
          <strong>{money(p.net_minor)}</strong>
        </dd>
      </dl>
      {p.account && (
        <p className="hint">
          Into the account of {p.account.holder_name} ending {p.account.number.slice(-4)}, {p.account.ifsc}.
        </p>
      )}
    </article>
  );
}
