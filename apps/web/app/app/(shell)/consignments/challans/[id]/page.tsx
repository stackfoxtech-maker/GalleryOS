import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import { PrintButton } from "../../../invoices/[id]/print-button";
import { day } from "../../../invoices/invoice";
import { cancelChallan, receiveWorks, saveTransport } from "../actions";
import { STATUS, type Challan, type ChallanItem } from "../challan";
import { ChallanDocument } from "../document";

export const metadata: Metadata = { title: "Challan · Gallery OS" };

const E_WAY_LIMIT = 50_000_00;

export default async function ChallanPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("consignment.challan.read")) redirect("/app");
  let c: Challan;
  try {
    c = await api(`/v1/challans/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const writes = gallery.permissions.includes("consignment.challan.write");
  const out = c.direction === "outward";
  const awaited = c.items.filter((i) => i.awaited);
  const value = c.items.reduce((n, i) => n + (i.value_minor ?? 0), 0);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();
  const fate = (i: ChallanItem) =>
    i.invoice ? `Sold on ${i.invoice}` : i.returned_on ? `${out ? "Back" : "Returned"} on ${day(i.returned_on)}${i.return_condition ? `: ${i.return_condition}` : ""}` : i.awaited ? (out ? "Still out" : "Here") : null;

  return (
    <>
      <div className="no-print">
        <p className="hint">
          <Link href="/app/consignments/challans">Challans</Link>
          {c.consignment_id && gallery.permissions.includes("consignment.agreement.read") && (
            <>
              {" "}
              · agreement <Link href={`/app/consignments/${c.consignment_id}`}>{c.agreement}</Link>
            </>
          )}
        </p>
        <h1>
          {c.number}, {c.party_name}
        </h1>
        <p className="hint">
          {STATUS[c.status]} · {out ? `left ${c.place}` : `arrived at ${c.place}`} on {day(c.issued_on)}
        </p>
        {out && !c.e_way_bill && value > E_WAY_LIMIT && c.status !== "cancelled" && (
          <p className="banner banner-warn">These works are worth more than ₹50,000, so the transporter usually needs an e-way bill. The limit within a state can differ: ask your accountant.</p>
        )}
        {c.items.some(fate) && (
          <section className="card stack" aria-labelledby="now">
            <h2 id="now">Works now</h2>
            {out && writes && awaited.length > 0 ? (
              <ActionForm action={receiveWorks.bind(null, c.id)}>
                <p>Tick what came back and note its condition.</p>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Back</th>
                      <th scope="col">Work</th>
                      <th scope="col">Condition now</th>
                    </tr>
                  </thead>
                  <tbody>
                    {awaited.map((i) => (
                      <tr key={i.edition_id}>
                        <td>
                          <input type="checkbox" name="back" value={i.edition_id} aria-label={i.description} />
                        </td>
                        <td>
                          <Link href={`/app/inventory/${i.artwork_id}`}>{i.description}</Link>
                        </td>
                        <td>
                          <input name={`condition-${i.edition_id}`} maxLength={500} aria-label={`Condition of ${i.description}`} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="location_id">They are now at</label>
                    <select id="location_id" name="location_id" defaultValue={c.location_id}>
                      {gallery.locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="day">Day</label>
                    <input id="day" name="day" type="date" defaultValue={today} min={c.issued_on} max={today} required />
                  </div>
                </div>
                <button type="submit">Record the return</button>
              </ActionForm>
            ) : null}
            <ul>
              {c.items
                .filter((i) => !(out && writes && i.awaited))
                .map((i) => (
                  <li key={i.edition_id}>
                    <Link href={`/app/inventory/${i.artwork_id}`}>{i.description}</Link> <span className="hint">{fate(i)}</span>
                  </li>
                ))}
            </ul>
            {!out && writes && awaited.length > 0 && c.consignment_id && (
              <p>
                <Link href={`/app/consignments/challans/new?${new URLSearchParams({ purpose: "outward:return", agreement: c.consignment_id })}`} className="button button-quiet">
                  Return works to {c.party_name}
                </Link>
              </p>
            )}
          </section>
        )}
        {writes && c.status !== "cancelled" && (
          <section className="card stack" aria-labelledby="transport-head">
            <h2 id="transport-head">Transport</h2>
            <ActionForm action={saveTransport.bind(null, c.id)}>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="e_way_bill">E-way bill number</label>
                  <input id="e_way_bill" name="e_way_bill" inputMode="numeric" defaultValue={c.e_way_bill ?? ""} maxLength={20} />
                </div>
                <div className="field">
                  <label htmlFor="transport">Carrier and vehicle</label>
                  <input id="transport" name="transport" defaultValue={c.transport ?? ""} maxLength={200} />
                </div>
              </div>
              <button type="submit" className="button-quiet">
                Save
              </button>
            </ActionForm>
            {c.status === "open" && (
              <details>
                <summary>Made by mistake</summary>
                <ActionForm action={cancelChallan.bind(null, c.id)}>
                  <p>The number stays used, and the works are back where they were.</p>
                  <div className="field">
                    <label htmlFor="reason">What went wrong</label>
                    <input id="reason" name="reason" required maxLength={500} />
                  </div>
                  <button type="submit">Cancel this challan</button>
                </ActionForm>
              </details>
            )}
          </section>
        )}
        {c.status === "cancelled" ? <p className="banner banner-warn">Cancelled: do not use this paper.</p> : <p><PrintButton /></p>}
      </div>
      <ChallanDocument challan={c} />
    </>
  );
}
