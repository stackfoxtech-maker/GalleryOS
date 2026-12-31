import { day, money } from "../../invoices/invoice";
import { purpose, type Challan } from "./challan";

/** The challan as printed, with what GST rule 55 asks for; for works that arrived, the receipt the sender gets. */
export function ChallanDocument({ challan: c }: { challan: Challan }) {
  const out = c.direction === "outward";
  const priced = c.items.some((i) => i.value_minor != null);
  const title = out ? "Delivery challan" : "Intake receipt";
  const gallery = { name: c.gallery_name, address: c.gallery_address, gstin: c.gstin };
  const party = { name: c.party_name, address: c.party_address, gstin: c.party_gstin };
  return (
    <article className="document" aria-label={`${title} ${c.number}`}>
      <header>
        <div>
          <h2>{title}</h2>
          {out && <p className="hint lines">{"☐ Original for consignee\n☐ Duplicate for transporter\n☐ Triplicate for consigner"}</p>}
        </div>
        <dl className="facts">
          <dt>Number</dt>
          <dd>{c.number}</dd>
          <dt>Date</dt>
          <dd>{day(c.issued_on)}</dd>
          {c.due_back_on && (
            <>
              <dt>Due back</dt>
              <dd>{day(c.due_back_on)}</dd>
            </>
          )}
          {c.their_reference && (
            <>
              <dt>Sender’s challan</dt>
              <dd>{c.their_reference}</dd>
            </>
          )}
          {c.agreement && (
            <>
              <dt>Agreement</dt>
              <dd>{c.agreement}</dd>
            </>
          )}
        </dl>
      </header>
      <div className="parties">
        <Party title="From" {...(out ? gallery : party)} />
        <Party title="To" {...(out ? party : gallery)} />
      </div>
      <p>
        <strong>Purpose:</strong> {purpose(c)}. This is not a sale.
      </p>
      <table>
        <caption className="visually-hidden">Works on this challan</caption>
        <thead>
          <tr>
            <th scope="col">No.</th>
            <th scope="col">Work</th>
            <th scope="col">HSN</th>
            <th scope="col">Qty</th>
            {priced && <th scope="col">Value</th>}
            <th scope="col">Condition</th>
          </tr>
        </thead>
        <tbody>
          {c.items.map((i, n) => (
            <tr key={i.edition_id}>
              <td data-label="No. ">{n + 1}</td>
              <td>{i.description}</td>
              <td data-label="HSN: ">{i.hsn ?? "—"}</td>
              <td data-label="Quantity: ">1</td>
              {priced && <td data-label="Value: ">{i.value_minor == null ? "Not stated" : money(i.value_minor)}</td>}
              <td data-label="Condition: ">{i.condition ?? "Not noted"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="facts">
        <dt>Works</dt>
        <dd>{c.items.length}</dd>
        {priced && (
          <>
            <dt>Total value</dt>
            <dd>{money(c.items.reduce((n, i) => n + (i.value_minor ?? 0), 0))}</dd>
          </>
        )}
        {c.e_way_bill && (
          <>
            <dt>E-way bill</dt>
            <dd>{c.e_way_bill}</dd>
          </>
        )}
        {c.transport && (
          <>
            <dt>Transport</dt>
            <dd>{c.transport}</dd>
          </>
        )}
      </dl>
      {c.note && <p className="lines">{c.note}</p>}
      <div className="parties">
        <p>
          For {c.gallery_name}
          <br />
          <br />
          {c.created_by}
        </p>
        <p>
          {out ? "Received in the condition above" : "Handed over by"}
          <br />
          <br />
          Name, signature and date
        </p>
      </div>
    </article>
  );
}

function Party({ title, name, address, gstin }: { title: string; name: string; address: string | null; gstin: string | null }) {
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <p className="lines">
        <strong>{name}</strong>
        {"\n"}
        {address}
      </p>
      {gstin && <p>GSTIN {gstin}</p>}
    </section>
  );
}
