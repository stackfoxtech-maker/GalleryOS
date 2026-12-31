import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import { day, money } from "../../../invoices/invoice";
import { changeBankDetails, holdSale, preparePayout } from "../../actions";
import { STATUS, percent, type Account, type Payee, type Sale } from "../../payout";

export const metadata: Metadata = { title: "Payout · Gallery OS" };

function why(s: Sale): string {
  if (s.state === "due") return `Due since ${day(s.due_on!)}, pay by ${day(s.pay_by!)}`;
  if (s.state === "window") return `Paid by the buyer; due on ${day(s.due_on!)}, after the days for a return`;
  if (s.state === "unpaid") return "The buyer has not paid in full";
  if (s.state === "held") return `Held: ${s.held_reason}`;
  if (s.state === "stated") return "On a statement that is waiting";
  return `The buyer got the money back, so ${money(-s.amount_minor)} comes off`;
}

export default async function PayeePage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app");
  let p: Payee;
  try {
    p = await api(`/v1/payouts/payees/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    if (e instanceof ApiError && e.status === 403) redirect("/app");
    throw e;
  }
  const now = p.sales.filter((s) => s.state === "due" || s.state === "reversal");
  const later = p.sales.filter((s) => s.state !== "due" && s.state !== "reversal");

  return (
    <>
      <p className="hint">
        <Link href="/app/payouts">Payouts</Link>
      </p>
      <h1>{p.name}</h1>
      <p className="hint">
        <Link href={p.kind === "artist" ? `/app/artists/${p.id}` : `/app/contacts/${p.id}`}>{p.kind === "artist" ? "Artist" : "Contact"}</Link>
      </p>
      <section className="card stack" aria-labelledby="due">
        <h2 id="due">{p.due_minor < 0 ? `Owes the gallery ${money(-p.due_minor)}` : `Due now: ${money(p.due_minor)}`}</h2>
        {now.length > 0 ? <Sales rows={now} prepares={p.prepares} /> : <p>No sale is due.</p>}
        {p.due_minor < 0 && <p>More was given back than is due. It comes off the next sales.</p>}
        {p.prepares && p.due_minor > 0 && (
          <ActionForm action={preparePayout.bind(null, p.id, p.due_minor)}>
            <h3>Prepare the statement</h3>
            {!p.account && <p className="banner banner-warn">There are no approved bank details, so this can only be paid by cheque. Add them below first if you want to pay into an account.</p>}
            <details>
              <summary>Deductions, additions and tax</summary>
              <p>Only what was agreed with {p.name} in writing, such as framing or transport.</p>
              {[0, 1, 2].map((i) => (
                <div key={i} className="grid-3">
                  <div className="field">
                    <label htmlFor={`adjust-${i}-text`}>Line {i + 1}: what for</label>
                    <input id={`adjust-${i}-text`} name={`adjust-${i}-text`} maxLength={200} />
                  </div>
                  <div className="field">
                    <label htmlFor={`adjust-${i}-kind`}>Line {i + 1}: kind</label>
                    <select id={`adjust-${i}-kind`} name={`adjust-${i}-kind`}>
                      <option value="deduct">Take off</option>
                      <option value="add">Add</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`adjust-${i}-amount`}>Line {i + 1}: amount (₹)</label>
                    <input id={`adjust-${i}-amount`} name={`adjust-${i}-amount`} inputMode="decimal" />
                  </div>
                </div>
              ))}
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="tds">TDS (% of the shares)</label>
                  <input id="tds" name="tds" inputMode="decimal" aria-describedby="tds-hint" />
                  <p id="tds-hint" className="hint">
                    Ask your accountant whether tax is deducted, and how much.
                  </p>
                </div>
                <div className="field">
                  <label htmlFor="tds_section">Section it is deducted under</label>
                  <input id="tds_section" name="tds_section" maxLength={50} />
                </div>
              </div>
            </details>
            <button type="submit">Prepare and ask for approval</button>
          </ActionForm>
        )}
      </section>
      {later.length > 0 && (
        <section className="card stack" aria-labelledby="later">
          <h2 id="later">Not in this payout</h2>
          <Sales rows={later} prepares={p.prepares} />
        </section>
      )}
      <section className="card stack" aria-labelledby="bank">
        <h2 id="bank">Bank details</h2>
        {p.account ? <Bank account={p.account} /> : <p>None approved yet.</p>}
        {p.proposed ? (
          <>
            <h3>Waiting for the owner’s approval</h3>
            <Bank account={p.proposed} />
            <p>
              {p.proposed.by} asked for this. Before approving, call {p.name} on a number you already have and compare the account. <Link href="/app/approvals">Go to approvals</Link>
            </p>
          </>
        ) : (
          p.prepares && (
            <details>
              <summary>{p.account ? "Change them" : "Add them"}</summary>
              <ActionForm action={changeBankDetails.bind(null, p.id)}>
                <p>The owner approves every change, with a fresh sign-in.</p>
                <div className="grid-3">
                  <Field name="holder_name" label="Name on the account" value={p.name} max={200} />
                  <Field name="number" label="Account number" max={30} numeric />
                  <Field name="ifsc" label="IFSC" max={20} />
                </div>
                <div className="field">
                  <label htmlFor="pan">PAN (optional, needed for TDS)</label>
                  <input id="pan" name="pan" maxLength={20} autoComplete="off" />
                </div>
                <div className="field">
                  <label htmlFor="reason">How you got these details</label>
                  <input id="reason" name="reason" maxLength={500} required />
                </div>
                <button type="submit">Ask for approval</button>
              </ActionForm>
            </details>
          )
        )}
      </section>
      {p.payouts.length > 0 && (
        <section className="card" aria-labelledby="statements">
          <h2 id="statements">Statements</h2>
          <ul>
            {p.payouts.map((s) => (
              <li key={s.id}>
                <Link href={`/app/payouts/${s.id}`}>{s.number}</Link>, {money(s.net_minor)}
                <span className="hint">
                  {" "}
                  · {STATUS[s.status]}
                  {s.paid_on && ` on ${day(s.paid_on)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Sales({ rows, prepares }: { rows: Sale[]; prepares: boolean }) {
  return (
    <ul className="stack">
      {rows.map((s) => (
        <li key={s.line_id}>
          <strong>{s.description}</strong>
          <br />
          <Link href={`/app/invoices/${s.invoice_id}`}>{s.invoice}</Link>, {day(s.sold_on)}, under <Link href={`/app/consignments/${s.consignment_id}`}>{s.agreement}</Link>
          <br />
          Price {money(s.price_minor)}
          {s.discount_minor > 0 && ` less discount ${money(s.discount_minor)}`}. Share {percent(s.share_bps)} of {money(s.base_minor)} = <strong>{money(s.share_minor)}</strong>{s.state === "reversal" ? " was paid." : `; the gallery keeps ${money(s.gallery_minor)}.`}
          <br />
          <span className={s.state === "held" || s.state === "reversal" ? "error" : "hint"}>{why(s)}</span>
          {prepares && s.state === "held" && (
            <ActionForm action={holdSale.bind(null, s.line_id)}>
              <button type="submit" className="button-quiet">
                The dispute is settled<span className="visually-hidden">: {s.description}</span>
              </button>
            </ActionForm>
          )}
          {prepares && ["due", "window", "unpaid"].includes(s.state) && (
            <details>
              <summary>
                Hold for a dispute<span className="visually-hidden">: {s.description}</span>
              </summary>
              <ActionForm action={holdSale.bind(null, s.line_id)}>
                <div className="field">
                  <label htmlFor={`hold-${s.line_id}`}>Why</label>
                  <input id={`hold-${s.line_id}`} name="reason" maxLength={500} required />
                </div>
                <button type="submit" className="button-quiet">
                  Hold it
                </button>
              </ActionForm>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

function Bank({ account: a }: { account: Account }) {
  return (
    <dl className="facts">
      <dt>Name</dt>
      <dd>{a.holder_name}</dd>
      <dt>Account</dt>
      <dd>{a.number}</dd>
      <dt>IFSC</dt>
      <dd>{a.ifsc}</dd>
      <dt>PAN</dt>
      <dd>{a.pan ?? "Not given"}</dd>
    </dl>
  );
}

function Field({ name, label, value, max, numeric }: { name: string; label: string; value?: string; max: number; numeric?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input id={name} name={name} defaultValue={value} maxLength={max} inputMode={numeric ? "numeric" : undefined} autoComplete="off" required />
    </div>
  );
}
