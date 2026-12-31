import { ActionForm } from "../../../action-form";
import { AskApproval } from "../../approvals/ask";
import { addWork, deleteDraft, issueInvoice, saveBuyerTaxId, saveInvoice } from "../actions";
import { KIND_LABELS, money, type Draft } from "../invoice";
import { Totals } from "./document";

const rupees = (minor: number) => String(minor / 100);

function LineFields({ i, line, rates }: { i: number; line?: Draft["lines"][number]; rates: Draft["rates"] }) {
  const id = (name: string) => `line-${i}-${name}`;
  const known = rates.some((r) => r.hsn === line?.hsn);
  return (
    <fieldset className="field invoice-line">
      <legend>{line ? `Line ${i + 1}` : "Another line, such as framing or delivery"}</legend>
      {line && <input type="hidden" name={id("id")} value={line.id} />}
      <div className="field">
        <label htmlFor={id("description")}>Description</label>
        <input id={id("description")} name={id("description")} defaultValue={line?.description} maxLength={500} />
      </div>
      <div className="grid-3">
        <div className="field">
          <label htmlFor={id("hsn")}>HSN and GST rate</label>
          <select id={id("hsn")} name={id("hsn")} defaultValue={line?.hsn ?? ""}>
            <option value="">Choose</option>
            {line?.hsn && !known && <option value={line.hsn}>{line.hsn}, no confirmed rate</option>}
            {rates.map((r) => (
              <option key={r.hsn} value={r.hsn}>
                {r.hsn}, {r.rate_bps / 100}%, {r.description}
              </option>
            ))}
          </select>
        </div>
        {line?.artwork_id ? (
          <input type="hidden" name={id("qty")} value={line.qty} />
        ) : (
          <div className="field">
            <label htmlFor={id("qty")}>Quantity</label>
            <input id={id("qty")} name={id("qty")} inputMode="numeric" defaultValue={line?.qty ?? 1} />
          </div>
        )}
        <div className="field">
          <label htmlFor={id("unit")}>Price before GST (₹)</label>
          <input id={id("unit")} name={id("unit")} inputMode="decimal" defaultValue={line && rupees(line.unit_minor)} />
        </div>
        <div className="field">
          <label htmlFor={id("discount")}>Discount (₹)</label>
          <input id={id("discount")} name={id("discount")} inputMode="decimal" defaultValue={line?.discount_minor ? rupees(line.discount_minor) : ""} />
        </div>
      </div>
      {line?.margin && (
        <details className="field" open={line.purchase_minor !== null}>
          <summary>Margin scheme: GST only on what you earn</summary>
          <input type="hidden" name={id("may_margin")} value="yes" />
          <div className="choices field">
            <label>
              <input type="checkbox" name={id("margin")} value="yes" defaultChecked={line.purchase_minor !== null} /> A second-hand work that the gallery bought, with no GST credit claimed on the purchase
            </label>
          </div>
          <div className="field">
            <label htmlFor={id("purchase")}>What the gallery paid (₹)</label>
            <input id={id("purchase")} name={id("purchase")} inputMode="decimal" defaultValue={(line.purchase_minor ?? line.cost_minor) != null ? rupees((line.purchase_minor ?? line.cost_minor)!) : ""} aria-describedby={id("purchase-hint")} />
            <p id={id("purchase-hint")} className="hint">
              The invoice shows the value GST is charged on, so the buyer can work this out. Keep the purchase papers.
            </p>
          </div>
        </details>
      )}
      {line && (
        <div className="choices">
          <label>
            <input type="checkbox" name={id("remove")} value="yes" /> Remove this line
          </label>
          <span className="hint">
            {money(line.taxable_minor)} plus {money(line.cgst_minor + line.sgst_minor + line.igst_minor)} GST
            {line.gst_value_minor < line.taxable_minor && ` on ${money(line.gst_value_minor)}`}
          </span>
        </div>
      )}
    </fieldset>
  );
}

/** S-SAL-03 the draft editor: save as often as needed; issuing gives it a number and closes it for good. */
export function Editor({ draft, canDraft, canIssue, mayAsk }: { draft: Draft; canDraft: boolean; canIssue: boolean; mayAsk: boolean }) {
  const kind = KIND_LABELS[draft.kind].toLowerCase();
  return (
    <>
      {canDraft && (
        <section className="card stack" aria-labelledby="edit">
          <h2 id="edit">Details</h2>
          <ActionForm action={saveInvoice.bind(null, draft.id)}>
            <input type="hidden" name="version" value={draft.version} />
            <div className="grid-3">
              <div className="field">
                <label htmlFor="buyer_name">Buyer&apos;s name</label>
                <input id="buyer_name" name="buyer_name" defaultValue={draft.buyer_name} maxLength={200} required />
              </div>
              <div className="field">
                <label htmlFor="buyer_gstin">Buyer&apos;s GSTIN, if registered</label>
                <input id="buyer_gstin" name="buyer_gstin" defaultValue={draft.buyer_gstin ?? ""} maxLength={15} autoCapitalize="characters" spellCheck={false} />
              </div>
              <div className="field">
                <label htmlFor="place_of_supply">Place of supply</label>
                <select
                  id="place_of_supply"
                  name="place_of_supply"
                  defaultValue={draft.supply_type === "export" ? "export" : (draft.place_of_supply ?? "")}
                  aria-describedby="place-hint"
                >
                  <option value="">Choose</option>
                  <option value="export">Outside India (export)</option>
                  {Object.entries(draft.states)
                    .sort((a, b) => a[1].localeCompare(b[1]))
                    .map(([code, name]) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                </select>
                <p id="place-hint" className="hint">
                  Where the work is delivered. Another state means IGST.
                </p>
              </div>
            </div>
            <div className="field">
              <label htmlFor="buyer_address">Buyer&apos;s address</label>
              <textarea id="buyer_address" name="buyer_address" rows={3} defaultValue={draft.buyer_address ?? ""} maxLength={500} />
            </div>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="location_id">Issued from</label>
                <select id="location_id" name="location_id" defaultValue={draft.location_id}>
                  {draft.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                      {l.gstin ? `, ${l.gstin}` : ", no GSTIN"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="due_on">Due on</label>
                <input id="due_on" name="due_on" type="date" defaultValue={draft.due_on ?? ""} aria-describedby="due-hint" />
                <p id="due-hint" className="hint">
                  Empty: your usual payment terms.
                </p>
              </div>
            </div>
            {draft.lines.map((line, i) => (
              <LineFields key={line.id} i={i} line={line} rates={draft.rates} />
            ))}
            <LineFields key={`new-${draft.lines.length}`} i={draft.lines.length} rates={draft.rates} />
            <details className="field" open={draft.schedule.length > 0}>
              <summary>Pay in parts: a deposit, milestones, the balance</summary>
              {[0, 1, 2, 3].map((i) => (
                <div className="grid-3" key={i}>
                  <div className="field">
                    <label htmlFor={`pay-${i}-label`}>Payment {i + 1}</label>
                    <input id={`pay-${i}-label`} name={`pay-${i}-label`} defaultValue={draft.schedule[i]?.label} maxLength={60} placeholder={i === 0 ? "Deposit" : "Balance"} />
                  </div>
                  <div className="field">
                    <label htmlFor={`pay-${i}-due`}>Due</label>
                    <input id={`pay-${i}-due`} name={`pay-${i}-due`} type="date" defaultValue={draft.schedule[i]?.due_on} />
                  </div>
                  <div className="field">
                    <label htmlFor={`pay-${i}-amount`}>Amount with GST (₹)</label>
                    <input id={`pay-${i}-amount`} name={`pay-${i}-amount`} inputMode="decimal" defaultValue={draft.schedule[i] && rupees(draft.schedule[i]!.amount_minor)} />
                  </div>
                </div>
              ))}
              <p className="hint">Together they must make the total.</p>
            </details>
            <div className="field">
              <label htmlFor="terms">Delivery and other terms</label>
              <textarea id="terms" name="terms" rows={3} defaultValue={draft.terms ?? ""} maxLength={2000} />
            </div>
            <button type="submit">Save draft</button>
          </ActionForm>
        </section>
      )}
      {canDraft && (
        <section className="card stack" aria-labelledby="add-work">
          <h2 id="add-work">Add a work</h2>
          <ActionForm action={addWork.bind(null, draft.id)}>
            <div className="field">
              <label htmlFor="inventory_no">Inventory number</label>
              <input id="inventory_no" name="inventory_no" maxLength={40} placeholder="GOS-0001" required />
            </div>
            <div className="field">
              <label htmlFor="copy">Copy (optional)</label>
              <input id="copy" name="copy" maxLength={10} aria-describedby="copy-hint" />
              <p id="copy-hint" className="hint">
                For an edition: a number, or ap-1 for an artist&apos;s proof. Empty takes the first free one.
              </p>
            </div>
            <button type="submit" className="button-quiet">
              Add work
            </button>
          </ActionForm>
        </section>
      )}
      {draft.buyer_pan.needed && (
        <section className="card stack" aria-labelledby="pan-title">
          <h2 id="pan-title">Buyer&apos;s PAN</h2>
          <p>
            {draft.buyer_pan.kind === "pan"
              ? "On file."
              : draft.buyer_pan.kind === "declaration"
                ? "They gave the declaration that is allowed instead of a PAN."
                : "The law asks for it at this amount."}
          </p>
          {canDraft && !draft.buyer_gstin && (
            <ActionForm action={saveBuyerTaxId.bind(null, draft.id)}>
              <div className="field">
                <label htmlFor="pan">{draft.buyer_pan.kind === "pan" ? "Replace the PAN" : "PAN"}</label>
                <input id="pan" name="pan" maxLength={10} autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-describedby="pan-hint" />
                <p id="pan-hint" className="hint">
                  Stored encrypted. Never ask for an Aadhaar number.
                </p>
              </div>
              <div className="choices field">
                <label>
                  <input type="checkbox" name="declaration" value="yes" /> They have no PAN and signed the permitted declaration
                </label>
              </div>
              <button type="submit" className="button-quiet">
                Save
              </button>
            </ActionForm>
          )}
        </section>
      )}
      <section className="card stack" aria-labelledby="issue">
        <h2 id="issue">Total and issue</h2>
        <Totals invoice={draft} inter={draft.igst_minor > 0} />
        {draft.problems.length > 0 ? (
          <div className="banner banner-warn">
            <p>Before this can be issued:</p>
            <ul>
              {draft.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            {draft.discount_only && mayAsk && <AskApproval action="discount" entityId={draft.id} payload={{ total_minor: draft.total_minor }} label="Ask a director to approve and issue it" />}
          </div>
        ) : canIssue ? (
          <ActionForm action={issueInvoice.bind(null, draft.id, draft.total_minor)}>
            <p>
              Save your changes first. Issuing gives the {kind} its number and it can never be edited again
              {draft.kind === "tax_invoice" && ", and marks its works as sold"}.
            </p>
            <button type="submit">Issue {kind}</button>
          </ActionForm>
        ) : (
          <p>Ready. Someone who may issue invoices can do the rest.</p>
        )}
      </section>
      {canDraft && (
        <ActionForm action={deleteDraft.bind(null, draft.id)}>
          <button type="submit" className="button-quiet">
            Delete this draft
          </button>
        </ActionForm>
      )}
    </>
  );
}
