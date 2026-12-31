import { ActionForm } from "../../../action-form";
import { money } from "../../invoices/invoice";
import { discardAgreement, saveAgreement } from "../actions";
import type { DraftAgreement } from "../agreement";

/** S-CSG-02: a draft. The clauses about ownership, term, share and payment are written from the fields, so they never say something else. */
export function Editor({ draft: a }: { draft: DraftAgreement }) {
  const clauses = [...a.terms.clauses, { title: "", text: "" }];
  return (
    <>
      <ActionForm action={saveAgreement.bind(null, a.id)}>
        <section className="card" aria-labelledby="party">
          <h2 id="party">Who it is with</h2>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="party_name">Full name, as on the agreement</label>
              <input id="party_name" name="party_name" defaultValue={a.party_name} required maxLength={200} />
            </div>
            <div className="field">
              <label htmlFor="party_email">Email</label>
              <input id="party_email" name="party_email" type="email" defaultValue={a.party_email ?? ""} maxLength={254} aria-describedby="party_email-hint" />
              <p id="party_email-hint" className="hint">
                The signing link goes here. Leave it empty to sign on paper.
              </p>
            </div>
            <div className="field">
              <label htmlFor="party_address">Address</label>
              <textarea id="party_address" name="party_address" defaultValue={a.party_address ?? ""} rows={3} maxLength={500} />
            </div>
          </div>
        </section>
        <section className="card" aria-labelledby="terms">
          <h2 id="terms">Terms</h2>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="starts_on">First day</label>
              <input id="starts_on" name="starts_on" type="date" defaultValue={a.starts_on} required />
            </div>
            <div className="field">
              <label htmlFor="ends_on">Last day (empty: until ended)</label>
              <input id="ends_on" name="ends_on" type="date" defaultValue={a.ends_on ?? ""} />
            </div>
            <div className="field">
              <label htmlFor="share">Owner’s share of a sale, %</label>
              <input id="share" name="share" inputMode="decimal" defaultValue={a.artist_share_bps / 100} required />
            </div>
            <div className="field">
              <label htmlFor="discount">A discount is borne by</label>
              <select id="discount" name="discount" defaultValue={a.terms.discount}>
                <option value="shared">Both, in proportion</option>
                <option value="gallery">The gallery alone</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="return_days">Days a buyer may return a work</label>
              <input id="return_days" name="return_days" type="number" min={0} max={90} defaultValue={a.terms.return_days} required />
            </div>
            <div className="field">
              <label htmlFor="pay_days">Days to pay the owner after that</label>
              <input id="pay_days" name="pay_days" type="number" min={0} max={180} defaultValue={a.terms.pay_days} required />
            </div>
          </div>
        </section>
        <section className="card" aria-labelledby="works">
          <h2 id="works">Works</h2>
          {a.works.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th scope="col">Work</th>
                  <th scope="col">Agreed price, ₹</th>
                  <th scope="col">Other share, %</th>
                  <th scope="col">Take off</th>
                </tr>
              </thead>
              <tbody>
                {a.works.map((w, i) => (
                  <tr key={w.artwork_id}>
                    <td>
                      {w.title}
                      <span className="hint">
                        {" "}
                        · {a.contact_id && `${w.artist} · `}
                        {w.inventory_no}
                      </span>
                      <input type="hidden" name={`work-${i}-id`} value={w.artwork_id} />
                      <input type="hidden" name={`work-${i}-no`} value={w.inventory_no} />
                    </td>
                    <td>
                      <input name={`work-${i}-price`} inputMode="decimal" defaultValue={w.agreed_price_minor === null ? "" : w.agreed_price_minor / 100} aria-label={`Agreed price of ${w.title}, rupees`} />
                    </td>
                    <td>
                      <input name={`work-${i}-share`} inputMode="decimal" defaultValue={w.artist_share_bps === null ? "" : w.artist_share_bps / 100} aria-label={`Share for ${w.title}, percent, if other than above`} />
                    </td>
                    <td>
                      <input type="checkbox" name={`work-${i}-remove`} value="yes" aria-label={`Take ${w.title} off`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {a.others.length > 0 && (
            <fieldset className="field">
              <legend>Add works by {a.party_name}</legend>
              <div className="choices">
                {a.others.map((w) => (
                  <label key={w.artwork_id}>
                    <input type="checkbox" name="other" value={w.artwork_id} /> {w.title}
                    <span className="hint">
                      {" "}
                      · {w.inventory_no}
                      {w.retail_price_minor !== null && ` · ${money(w.retail_price_minor)}`}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {a.contact_id && (
            <div className="field">
              <label htmlFor="add">Add a work by its inventory number</label>
              <input id="add" name="add" maxLength={40} />
            </div>
          )}
          {a.works.length + a.others.length === 0 && a.artist_id && <p>Add the artist’s works to the inventory first.</p>}
        </section>
        <section className="card" aria-labelledby="clauses">
          <h2 id="clauses">Clauses</h2>
          <p className="hint">Written from the terms above, as last saved:</p>
          {a.fixed_clauses.map((c) => (
            <p key={c.title}>
              <strong>{c.title}.</strong> {c.text}
            </p>
          ))}
          <p className="hint">Yours to change. Empty one to leave it out. Your next agreement starts from these. Have a lawyer read them once.</p>
          {clauses.map((c, i) => (
            <div key={i} className="field">
              <label htmlFor={`clause-${i}-title`}>{c.title ? `Clause: ${c.title}` : "Another clause"}</label>
              <input id={`clause-${i}-title`} name={`clause-${i}-title`} defaultValue={c.title} maxLength={100} placeholder="Title" />
              <textarea name={`clause-${i}-text`} defaultValue={c.text} rows={c.text ? 3 : 2} maxLength={4000} aria-label={`Text of ${c.title || "the other clause"}`} />
            </div>
          ))}
        </section>
        {a.problems.length > 0 && <p className="banner banner-warn">Before it can be sent: {a.problems.join(". ")}.</p>}
        <div className="row-actions">
          <button type="submit" name="do" value="save" className="button-quiet">
            Save
          </button>
          <button type="submit" name="do" value="send">
            {a.party_email ? "Save and send for signature" : "Save and finish the wording"}
          </button>
        </div>
      </ActionForm>
      <ActionForm action={discardAgreement.bind(null, a.id)}>
        <button type="submit" className="button-quiet">
          Delete this draft
        </button>
      </ActionForm>
    </>
  );
}
