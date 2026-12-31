import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { AskApproval } from "../../approvals/ask";
import { when } from "../../inbox/enquiry";
import { money } from "../../inventory/columns";
import { KIND_LABELS } from "../../invoices/invoice";
import { acceptOffer, counterOffer, declineOffer, invoiceOffer } from "../actions";
import { AmountFields, below, standing, type Offer } from "../offer";

export const metadata: Metadata = { title: "Offer · Gallery OS" };

interface Details extends Offer {
  moves: { id: string; kind: "offer" | "counter" | "accept" | "decline" | "expire"; from_gallery: boolean | null; amount_minor: number; note: string | null; created_at: string; by: string | null }[];
  /** Too far below the price for this person to agree to alone. */
  needs_approval: boolean;
  /** Somebody else is first on the work's waitlist. */
  others_waiting: boolean;
}

const HOLD_DAYS = 7;
const DID = { offer: "offered", counter: "offered", accept: "agreed", decline: "said no", expire: "" };

/** S-SAL-01 one offer: how it stands, the answers, and every step so far. */
export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("sales.offer.write")) redirect("/app");
  let offer: Details;
  try {
    offer = await api(`/v1/offers/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const { contact, artwork, invoice } = offer;
  const amount = money(offer.amount_minor, offer.currency);
  const open = offer.status === "open" && Date.parse(offer.until) > Date.now();
  const last = offer.moves.at(-1)!.id;
  const skip = offer.others_waiting && (
    <div className="choices field">
      <label>
        <input type="checkbox" name="skip_waitlist" value="yes" />
        Someone else is first on the waitlist for this work: go past them
      </label>
    </div>
  );

  return (
    <>
      <p className="hint">
        <Link href="/app/offers">Offers</Link> · <Link href={`/app/inventory/${artwork.id}`}>{artwork.title}</Link>
        {offer.copy && `, copy ${offer.copy}`}
      </p>
      <h1>
        {amount} {offer.from_gallery ? "to" : "from"} {contact.name}
      </h1>
      <p className="hint">
        {standing(offer)}
        {offer.status === "open" && `, until ${when(offer.until)}`}
        {offer.list_minor != null && ` · Priced at ${money(offer.list_minor, offer.currency)}`}
        {below(offer) && `, ${below(offer)}`} · <Link href={`/app/contacts/${contact.id}`}>Open contact</Link>
      </p>

      {open && (
        <section className="card stack" aria-labelledby="agree">
          <h2 id="agree">{offer.from_gallery ? `${contact.name} agrees` : "Agree to it"}</h2>
          {offer.needs_approval ? (
            <>
              <p>This is further below the price than you may agree to alone. A director or the owner has to approve it. Then the work is held for {contact.name} for {HOLD_DAYS} days.</p>
              {/* The approver sees no waitlist here, so the asker says that there is one. */}
              {offer.others_waiting && <p>Someone else is first on the waitlist for this work. Say in your reason why {contact.name} goes first.</p>}
              <AskApproval action="offer" entityId={offer.id} payload={{ move: last, hold_days: HOLD_DAYS, skip_waitlist: offer.others_waiting }} />
            </>
          ) : (
            <ActionForm action={acceptOffer.bind(null, offer.id, last)}>
              <div className="field">
                <label htmlFor="hold_days">Hold the work for them, in days</label>
                <input id="hold_days" name="hold_days" type="number" min={0} max={90} defaultValue={HOLD_DAYS} aria-describedby="hold-hint" required />
                <p id="hold-hint" className="hint">
                  Nobody else can buy or hold it meanwhile. 0 is until the end of today.
                </p>
              </div>
              {skip}
              <button type="submit">Agree on {amount}</button>
            </ActionForm>
          )}
        </section>
      )}
      {open && (
        <section className="card stack" aria-labelledby="counter">
          <h2 id="counter">Another amount</h2>
          <ActionForm key={last} action={counterOffer.bind(null, offer.id, last)}>
            <AmountFields by={offer.from_gallery ? "collector" : "gallery"} currency={offer.currency} />
            <button type="submit">Add the counter-offer</button>
          </ActionForm>
        </section>
      )}
      {open && (
        <section className="card stack" aria-labelledby="decline">
          <h2 id="decline">Say no</h2>
          <ActionForm action={declineOffer.bind(null, offer.id, last)}>
            <fieldset className="field">
              <legend>Who said no?</legend>
              <div className="choices">
                <label>
                  <input type="radio" name="by" value="gallery" defaultChecked={!offer.from_gallery} /> We did
                </label>
                <label>
                  <input type="radio" name="by" value="collector" defaultChecked={offer.from_gallery} /> They did
                </label>
              </div>
            </fieldset>
            <div className="field">
              <label htmlFor="why">Reason (optional, for your team)</label>
              <input id="why" name="note" maxLength={1000} />
            </div>
            <button type="submit" className="button-quiet">
              Close the offer
            </button>
          </ActionForm>
        </section>
      )}

      {offer.status === "accepted" && (
        <section className="card stack" aria-labelledby="sell">
          <h2 id="sell">{invoice ? "Its document" : "Make the document"}</h2>
          {invoice && (
            <p>
              <Link href={`/app/invoices/${invoice.id}`}>
                {KIND_LABELS[invoice.kind]} {invoice.number ?? "(draft)"}
              </Link>
              {invoice.status === "cancelled" && ", cancelled"}
            </p>
          )}
          {(!invoice || invoice.status === "cancelled") &&
            (gallery.permissions.includes("sales.invoice.draft") ? (
              <ActionForm action={invoiceOffer.bind(null, offer.id)}>
                <div className="field">
                  <label htmlFor="kind">At {amount}, plus GST</label>
                  <select id="kind" name="kind" defaultValue="tax_invoice">
                    <option value="tax_invoice">Invoice, to sell now</option>
                    <option value="quote">Quote</option>
                    <option value="proforma">Proforma invoice, to ask for payment first</option>
                  </select>
                </div>
                <button type="submit">Start</button>
              </ActionForm>
            ) : (
              <p>Ask a person who makes your invoices to open this offer.</p>
            ))}
        </section>
      )}

      <section className="card" aria-labelledby="steps">
        <h2 id="steps">Every step</h2>
        <ol className="timeline">
          {offer.moves.map((m) => (
            <li key={m.id}>
              <strong>
                {m.kind === "expire" ? "It ran out" : `${m.from_gallery ? "We" : contact.name} ${DID[m.kind]}`}
                {(m.kind === "offer" || m.kind === "counter") && ` ${money(m.amount_minor, offer.currency)}`}
              </strong>{" "}
              <span className="hint">
                {when(m.created_at)}
                {m.by && `, added by ${m.by}`}
              </span>
              {m.note && <p className="lines">{m.note}</p>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
