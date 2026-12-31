import { day, money, type Invoice } from "../invoice";

const TITLES = { quote: "Quote", proforma: "Proforma invoice", tax_invoice: "Tax invoice", credit_note: "Credit note" };
const pct = (bps: number) => `${bps / 100}%`;

/** The issued document, as printed: the particulars GST rule 46 asks for. */
export function Document({ invoice: i }: { invoice: Invoice }) {
  const title = i.kind === "tax_invoice" && !i.gstin ? "Invoice" : TITLES[i.kind];
  const exported = i.supply_type === "export";
  const inter = i.igst_minor > 0;
  const margin = i.lines.some((l) => l.gst_value_minor < l.taxable_minor);
  return (
    <article className="document" aria-label={`${title} ${i.number}`}>
      <header>
        <div>
          <h2>{title}</h2>
          {i.kind === "tax_invoice" && <p className="hint">Original for recipient</p>}
        </div>
        <dl className="facts">
          <dt>Number</dt>
          <dd>{i.number}</dd>
          <dt>Date</dt>
          <dd>{day(i.issued_at!)}</dd>
          {i.kind === "tax_invoice" && i.due_on && (
            <>
              <dt>Due</dt>
              <dd>{day(i.due_on)}</dd>
            </>
          )}
          {i.reference_number && (
            <>
              <dt>For invoice</dt>
              <dd>{i.reference_number}</dd>
            </>
          )}
        </dl>
      </header>
      <div className="parties">
        <section aria-label="Seller">
          <h3>From</h3>
          <p className="lines">
            <strong>{i.supplier_name}</strong>
            {"\n"}
            {i.supplier_address}
          </p>
          {i.gstin && <p>GSTIN {i.gstin}</p>}
        </section>
        <section aria-label="Buyer">
          <h3>To</h3>
          <p className="lines">
            <strong>{i.buyer_name}</strong>
            {"\n"}
            {i.buyer_address}
          </p>
          {i.buyer_gstin && <p>GSTIN {i.buyer_gstin}</p>}
          {i.place && (
            <p>
              Place of supply: {i.place}
              {!exported && ` (${i.place_of_supply})`}
            </p>
          )}
        </section>
      </div>
      {exported && i.kind !== "quote" && i.gstin && (
        <p>
          {i.lut_number
            ? `Supply meant for export under letter of undertaking ${i.lut_number} without payment of integrated tax`
            : "Supply meant for export on payment of integrated tax"}
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th scope="col">Description</th>
            <th scope="col">HSN</th>
            <th scope="col">Qty</th>
            <th scope="col">Price</th>
            <th scope="col">Discount</th>
            <th scope="col">Taxable value</th>
            {i.gstin && <th scope="col">GST</th>}
          </tr>
        </thead>
        <tbody>
          {i.lines.map((l) => (
            <tr key={l.id}>
              <td>{l.description}</td>
              <td data-label="HSN: ">{l.hsn}</td>
              <td data-label="Qty: ">{l.qty}</td>
              <td data-label="Price: ">{money(l.unit_minor)}</td>
              <td data-label="Discount: ">{l.discount_minor > 0 ? money(l.discount_minor) : "—"}</td>
              <td data-label="Taxable value: ">
                {money(l.gst_value_minor)}
                {l.gst_value_minor < l.taxable_minor && " *"}
              </td>
              {i.gstin && (
                <td>
                  {l.igst_minor > 0 && `IGST ${pct(l.tax_rate_bps ?? 0)} ${money(l.igst_minor)}`}
                  {l.cgst_minor > 0 && (
                    <>
                      CGST {pct((l.tax_rate_bps ?? 0) / 2)} {money(l.cgst_minor)}
                      <br />
                      SGST/UTGST {pct((l.tax_rate_bps ?? 0) / 2)} {money(l.sgst_minor)}
                    </>
                  )}
                  {l.igst_minor + l.cgst_minor === 0 && "—"}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <Totals invoice={i} inter={inter} />
      {margin && i.gstin && <p className="hint">* Second-hand work sold under the margin scheme: the taxable value is the seller&apos;s margin (rule 32(5) of the CGST Rules, 2017).</p>}
      {i.schedule.length > 0 && i.kind !== "credit_note" && (
        <section aria-label="Payment schedule">
          <h3>Payment schedule</h3>
          <dl className="facts">
            {i.schedule.map((s) => (
              <div key={s.label + s.due_on} style={{ display: "contents" }}>
                <dt>
                  {s.label}, by {day(s.due_on)}
                </dt>
                <dd>{money(s.amount_minor)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {i.terms && (
        <section aria-label={i.kind === "credit_note" ? "Reason" : "Terms"}>
          <h3>{i.kind === "credit_note" ? "Reason" : "Terms"}</h3>
          <p className="lines">{i.terms}</p>
        </section>
      )}
      {i.payment_details && (
        <section aria-label="Payment">
          <h3>Payment</h3>
          <p className="lines">{i.payment_details}</p>
        </section>
      )}
      {i.kind === "tax_invoice" && i.gstin && <p>Tax payable on reverse charge: No</p>}
      <p className="signature">
        For {i.supplier_name}
        <br />
        <br />
        <br />
        Authorised signatory
      </p>
    </article>
  );
}

export function Totals({ invoice: i, inter }: { invoice: Pick<Invoice, "lines" | "taxable_minor" | "cgst_minor" | "sgst_minor" | "igst_minor" | "total_minor">; inter: boolean }) {
  const value = i.lines.reduce((n, l) => n + l.gst_value_minor, 0);
  return (
    <dl className="facts totals">
      {value < i.taxable_minor && (
        <>
          <dt>Price before GST</dt>
          <dd>{money(i.taxable_minor)}</dd>
        </>
      )}
      <dt>Taxable value</dt>
      <dd>{money(value)}</dd>
      {inter ? (
        <>
          <dt>IGST</dt>
          <dd>{money(i.igst_minor)}</dd>
        </>
      ) : (
        i.cgst_minor > 0 && (
          <>
            <dt>CGST</dt>
            <dd>{money(i.cgst_minor)}</dd>
            <dt>SGST/UTGST</dt>
            <dd>{money(i.sgst_minor)}</dd>
          </>
        )
      )}
      <dt>
        <strong>Total</strong>
      </dt>
      <dd>
        <strong>{money(i.total_minor)}</strong>
      </dd>
    </dl>
  );
}
