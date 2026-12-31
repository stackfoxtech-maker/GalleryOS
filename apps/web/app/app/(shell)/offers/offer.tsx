import Link from "next/link";
import { dayFromNow } from "../holds/hold-table";
import { when } from "../inbox/enquiry";
import { money } from "../inventory/columns";

export interface Offer {
  id: string;
  status: "open" | "accepted" | "declined" | "expired";
  amount_minor: number;
  currency: string;
  /** Who named the amount; the other side answers. */
  from_gallery: boolean;
  until: string;
  closed_at: string | null;
  owner: string;
  copy: string | null;
  list_minor: number | null;
  contact: { id: string; name: string };
  artwork: { id: string; title: string; inventory_no: string };
  invoice: { id: string; kind: "quote" | "proforma" | "tax_invoice"; number: string | null; status: string } | null;
}

export const STATUS = { open: "Open", accepted: "Agreed", declined: "Declined", expired: "Ran out" };
export const standing = (o: Offer) => (o.status !== "open" ? STATUS[o.status] : o.from_gallery ? "Waiting for them" : "Waiting for you");

/** "10% below the price"; nothing when the work has none or the offer is not below it. */
export function below(o: Offer): string | null {
  if (!o.list_minor || o.amount_minor >= o.list_minor) return null;
  return `${Number(((1 - o.amount_minor / o.list_minor) * 100).toFixed(1))}% below the price`;
}

export function OfferTable({ offers, onWork = false }: { offers: Offer[]; onWork?: boolean }) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Collector</th>
          {!onWork && <th scope="col">Work</th>}
          <th scope="col">Amount</th>
          <th scope="col">Now</th>
          <th scope="col">By</th>
        </tr>
      </thead>
      <tbody>
        {offers.map((o) => (
          <tr key={o.id}>
            <td>
              <Link href={`/app/offers/${o.id}`}>{o.contact.name}</Link>
              {o.copy && <span className="hint"> · copy {o.copy}</span>}
            </td>
            {!onWork && (
              <td>
                <Link href={`/app/inventory/${o.artwork.id}`}>{o.artwork.title}</Link> <span className="hint">{o.artwork.inventory_no}</span>
              </td>
            )}
            <td>
              {money(o.amount_minor, o.currency)}
              {below(o) && <p className="hint">{below(o)}</p>}
            </td>
            <td>
              {standing(o)}
              <p className="hint">{o.closed_at ? when(o.closed_at) : `until ${when(o.until)}`}</p>
            </td>
            <td>{o.owner}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The amount, who names it and until when: for a first offer and for a counter-offer. */
export function AmountFields({ by, currency, amount }: { by: "collector" | "gallery"; currency: string; amount?: number }) {
  return (
    <>
      <fieldset className="field">
        <legend>Whose offer is it?</legend>
        <div className="choices">
          <label>
            <input type="radio" name="by" value="collector" defaultChecked={by === "collector"} /> Theirs
          </label>
          <label>
            <input type="radio" name="by" value="gallery" defaultChecked={by === "gallery"} /> Ours
          </label>
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor="amount">Amount before GST ({currency})</label>
        <input id="amount" name="amount" inputMode="decimal" defaultValue={amount && amount / 100} required />
      </div>
      <div className="field">
        <label htmlFor="until">It stands until the end of</label>
        <input id="until" name="until" type="date" min={dayFromNow(0)} max={dayFromNow(90)} defaultValue={dayFromNow(7)} required />
      </div>
      <div className="field">
        <label htmlFor="note">Note (optional, for your team)</label>
        <textarea id="note" name="note" rows={3} maxLength={1000} />
      </div>
    </>
  );
}
