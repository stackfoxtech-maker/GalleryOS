import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import { createChallan } from "../actions";
import { PURPOSES } from "../challan";

export const metadata: Metadata = { title: "New challan · Gallery OS" };

interface Prepared {
  party: { name: string; address: string | null } | null;
  works: { artwork_id: string; inventory_no: string; copy: string; description: string; value_minor: number | null }[];
  problems: string[];
}
interface Agreement {
  id: string;
  reference: string;
  party_name: string;
}

/** S-CSG-03 "create": first what for and which works, then the details. The first step is a plain link, so other pages can start in the middle. */
export default async function NewChallanPage({ searchParams }: { searchParams: Promise<{ purpose?: string; agreement?: string; works?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("consignment.challan.write")) redirect("/app");
  const { purpose = "", agreement = "", works = "" } = await searchParams;
  const tenant = { tenant: gallery.id };
  const [direction = "", reason = ""] = purpose.split(":");
  const usesAgreement = purpose === "inward:consignment" || purpose === "outward:return";
  let found: Prepared | null = null;
  if (purpose in PURPOSES && (agreement || works.trim())) {
    try {
      found = await api<Prepared>("/v1/challans/prepare", { ...tenant, method: "POST", body: { direction, consignment_id: usesAgreement ? agreement : "", works } });
    } catch (e) {
      if (e instanceof ApiError && [400, 404, 409].includes(e.status)) notFound();
      throw e;
    }
  }
  const back = (
    <p className="hint">
      <Link href="/app/consignments/challans">Challans</Link>
    </p>
  );

  if (!found?.works.length || found.problems.length) {
    const agreements = gallery.permissions.includes("consignment.agreement.read")
      ? (await Promise.all(["active", "expiring"].map((tab) => api<{ consignments: Agreement[] }>(`/v1/consignments?tab=${tab}`, tenant)))).flatMap((r) => r.consignments)
      : [];
    const unique = [...new Map(agreements.map((a) => [a.id, a])).values()];
    return (
      <>
        {back}
        <h1>Works come in or go out</h1>
        <p>For works that move without being sold. A sold work goes out with its invoice.</p>
        {found && <p className="banner banner-warn">{found.problems.length ? `${found.problems.join(". ")}.` : direction === "inward" ? "Every work on this agreement is already here." : "No work on this agreement is here to go back."}</p>}
        {!found && purpose in PURPOSES && <p className="banner banner-warn">Choose an agreement, or write the inventory numbers of the works.</p>}
        <form className="card">
          {(["inward", "outward"] as const).map((d) => (
            <fieldset key={d} className="field">
              <legend>{d === "inward" ? "They come in" : "They go out"}</legend>
              <div className="choices">
                {Object.entries(PURPOSES)
                  .filter(([value]) => value.startsWith(d))
                  .map(([value, label]) => (
                    <label key={value}>
                      <input type="radio" name="purpose" value={value} defaultChecked={value === purpose} required /> {label}
                    </label>
                  ))}
              </div>
            </fieldset>
          ))}
          {unique.length > 0 && (
            <div className="field">
              <label htmlFor="agreement">Agreement</label>
              <select id="agreement" name="agreement" defaultValue={agreement} aria-describedby="agreement-hint">
                <option value="">None</option>
                {unique.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.reference}, {a.party_name}
                  </option>
                ))}
              </select>
              <p id="agreement-hint" className="hint">
                For works that come in on consignment, or go back to their owner: lists its works for you.
              </p>
            </div>
          )}
          <div className="field">
            <label htmlFor="works">Or inventory numbers, one on each line</label>
            <textarea id="works" name="works" rows={4} defaultValue={works} aria-describedby="works-hint" />
            <p id="works-hint" className="hint">
              For one copy of an edition add its number, like GOS-0002 3, or ap-1 for a proof.
            </p>
          </div>
          <button type="submit">Continue</button>
        </form>
      </>
    );
  }

  const inward = direction === "inward";
  const comesBack = inward ? ["loan", "approval"].includes(reason) : reason !== "return";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();
  return (
    <>
      {back}
      <h1>{inward ? "Works that arrived" : "Works that go out"}</h1>
      <p className="hint">
        {PURPOSES[purpose]}. <Link href={`/app/consignments/challans/new?${new URLSearchParams({ purpose, works })}`}>Start again</Link>
      </p>
      <ActionForm action={createChallan.bind(null, direction, reason, usesAgreement && agreement ? agreement : null)}>
        <section className="card" aria-labelledby="works">
          <h2 id="works">Works</h2>
          {inward && <p>Count them. Take the tick off what did not arrive, and say so in the note.</p>}
          <table>
            <thead>
              <tr>
                <th scope="col">{inward ? "Arrived" : "Goes"}</th>
                <th scope="col">Work</th>
                <th scope="col">Value, ₹</th>
                <th scope="col">Condition</th>
              </tr>
            </thead>
            <tbody>
              {found.works.map((w, i) => (
                <tr key={`${w.artwork_id} ${w.copy}`}>
                  <td>
                    <input type="checkbox" name={`line-${i}-on`} value="yes" defaultChecked aria-label={w.description} />
                    <input type="hidden" name={`line-${i}-id`} value={w.artwork_id} />
                    <input type="hidden" name={`line-${i}-copy`} value={w.copy} />
                  </td>
                  <td>
                    {w.description}
                    <span className="hint"> · {w.inventory_no}</span>
                  </td>
                  <td>
                    <input name={`line-${i}-value`} inputMode="decimal" defaultValue={w.value_minor === null ? "" : w.value_minor / 100} aria-label={`Value of ${w.description}, rupees`} />
                  </td>
                  <td>
                    <input name={`line-${i}-condition`} maxLength={500} placeholder="Good, small mark on frame" aria-label={`Condition of ${w.description}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card" aria-labelledby="who">
          <h2 id="who">{inward ? "Who sent them" : "Who gets them"}</h2>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="party_name">{reason === "fair" ? "Fair or venue" : "Name"}</label>
              <input id="party_name" name="party_name" defaultValue={found.party?.name} required maxLength={200} />
            </div>
            <div className="field">
              <label htmlFor="party_address">Address</label>
              <textarea id="party_address" name="party_address" rows={3} defaultValue={found.party?.address ?? ""} required={!inward} maxLength={500} />
            </div>
            <div className="field">
              <label htmlFor="party_gstin">GSTIN, if registered</label>
              <input id="party_gstin" name="party_gstin" maxLength={15} />
            </div>
          </div>
        </section>
        <section className="card" aria-labelledby="move">
          <h2 id="move">The move</h2>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="location_id">{inward ? "They are now at" : "They leave from"}</label>
              <select id="location_id" name="location_id">
                {gallery.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="issued_on">Day</label>
              <input id="issued_on" name="issued_on" type="date" defaultValue={today} max={today} required />
            </div>
            {comesBack && (
              <div className="field">
                <label htmlFor="due_back_on">{inward ? "We return them by" : "Due back by"}</label>
                <input id="due_back_on" name="due_back_on" type="date" min={today} required={purpose === "outward:approval"} />
                {purpose === "outward:approval" && <p className="hint">Within six months: after that the law treats them as sold.</p>}
              </div>
            )}
            {inward && (
              <div className="field">
                <label htmlFor="their_reference">Number of the sender’s challan</label>
                <input id="their_reference" name="their_reference" maxLength={50} />
              </div>
            )}
            <div className="field">
              <label htmlFor="e_way_bill">E-way bill number</label>
              <input id="e_way_bill" name="e_way_bill" inputMode="numeric" maxLength={20} />
              <p className="hint">Usually needed above ₹50,000. You can add it later.</p>
            </div>
            <div className="field">
              <label htmlFor="transport">Carrier and vehicle</label>
              <input id="transport" name="transport" maxLength={200} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="note">Note, printed on the {inward ? "receipt" : "challan"}</label>
            <textarea id="note" name="note" rows={2} maxLength={1000} />
          </div>
        </section>
        {reason === "return" && <p className="banner banner-warn">Returned works leave the gallery for good: they can no longer be sold, and their agreement no longer covers them.</p>}
        <button type="submit">{inward ? "Record the arrival" : "Make the challan"}</button>
      </ActionForm>
    </>
  );
}
