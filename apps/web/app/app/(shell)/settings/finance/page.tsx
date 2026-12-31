import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { money } from "../../invoices/invoice";
import { addRate, removeRate, saveTaxSettings } from "./actions";

export const metadata: Metadata = { title: "Tax and invoicing · Gallery OS" };

interface Rate {
  id: string;
  hsn: string;
  description: string;
  rate_bps: number;
  effective_from: string;
}

interface Tax {
  settings: {
    gst_unregistered: boolean;
    discount_limit_bps: number;
    payment_terms_days: number;
    payment_details: string | null;
    lut_number: string | null;
    lut_fy: string | null;
    remind_buyers: boolean;
    margin_scheme: boolean;
  } | null;
  fy: string;
  rates: Rate[];
  suggested: Omit<Rate, "id">[];
  registrations: { id: string; name: string; gstin: string | null }[];
  series: { gstin: string; fy: string; kind: string; next_no: number }[];
  limits: { code: string; value_minor: number; source: string }[];
}

/** The limits something enforces today; the cash limit joins with payments (S-SAL-04). */
const LIMITS: Record<string, string> = {
  pan_required_above: "The buyer's PAN is needed above",
  resale_share_above: "Resales are flagged for artist resale share above",
};
const KINDS: Record<string, string> = { quote: "Quotes", proforma: "Proformas", tax_invoice: "Invoices", credit_note: "Credit notes" };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "UTC" });

/** S-SET-03 tax, numbering and finance setup. shortcut: no chosen number format. */
export default async function TaxPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("finance.tax.configure")) redirect("/app");
  const { settings, fy, rates, suggested, registrations, series, limits } = await api<Tax>("/v1/settings/tax", { tenant: gallery.id });
  const next = suggested[0];

  return (
    <>
      <h1>Tax and invoicing</h1>
      <p className="banner banner-warn">Confirm every rate and limit here with your chartered accountant before you issue invoices.</p>

      <section className="card stack" aria-labelledby="registrations">
        <h2 id="registrations">GST registrations</h2>
        <ul>
          {registrations.map((r) => (
            <li key={r.id}>
              {r.name}: {r.gstin ?? <span className="hint">no GSTIN</span>}
            </li>
          ))}
        </ul>
        {gallery.permissions.includes("settings.org.write") && (
          <p>
            <Link href="/app/settings">Change a location&apos;s GSTIN or address</Link>
          </p>
        )}
      </section>

      <section className="card stack" aria-labelledby="rates">
        <h2 id="rates">HSN codes and GST rates</h2>
        {rates.length === 0 ? (
          <p className="hint">No confirmed rates yet. Tax invoices need one for each HSN you sell under.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">HSN</th>
                <th scope="col">Goods</th>
                <th scope="col">Rate</th>
                <th scope="col">From</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rates.map((r) => (
                <tr key={r.id}>
                  <td>{r.hsn}</td>
                  <td>{r.description}</td>
                  <td>{r.rate_bps / 100}%</td>
                  <td>{day(r.effective_from)}</td>
                  <td>
                    <ActionForm action={removeRate.bind(null, r.id)}>
                      <button type="submit" className="button-quiet">
                        Remove
                        <span className="visually-hidden">
                          {" "}
                          the rate for HSN {r.hsn} from {day(r.effective_from)}
                        </span>
                      </button>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3>{next ? "Suggested, to confirm with your accountant" : "Add a rate"}</h3>
        <ActionForm action={addRate}>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="hsn">HSN code</label>
              <input id="hsn" name="hsn" inputMode="numeric" maxLength={8} defaultValue={next?.hsn} required />
            </div>
            <div className="field">
              <label htmlFor="description">Goods</label>
              <input id="description" name="description" maxLength={200} defaultValue={next?.description} required />
            </div>
            <div className="field">
              <label htmlFor="rate">GST rate (%)</label>
              <input id="rate" name="rate" inputMode="decimal" defaultValue={next && next.rate_bps / 100} required />
            </div>
            <div className="field">
              <label htmlFor="effective_from">Applies from</label>
              <input id="effective_from" name="effective_from" type="date" defaultValue={next?.effective_from} required />
            </div>
          </div>
          <div className="choices field">
            <label>
              <input type="checkbox" name="confirmed" value="yes" required /> Our accountant has confirmed this code and rate
            </label>
          </div>
          <p className="hint">A new rate for a code you already have starts today or later. Issued documents keep the rate they were issued with.</p>
          <button type="submit">Add rate</button>
        </ActionForm>
      </section>

      <section className="card stack" aria-labelledby="terms">
        <h2 id="terms">Invoicing</h2>
        <ActionForm action={saveTaxSettings}>
          <div className="choices field">
            <label>
              <input type="checkbox" name="gst_unregistered" value="yes" defaultChecked={settings?.gst_unregistered} /> The gallery is not registered for GST:
              invoices from locations without a GSTIN carry no tax
            </label>
          </div>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="payment_terms_days">Payment due after (days)</label>
              <input id="payment_terms_days" name="payment_terms_days" inputMode="numeric" defaultValue={settings?.payment_terms_days ?? 7} required />
            </div>
            <div className="field">
              <label htmlFor="discount_limit">Discount limit (%)</label>
              <input id="discount_limit" name="discount_limit" inputMode="decimal" defaultValue={(settings?.discount_limit_bps ?? 1000) / 100} aria-describedby="discount-hint" required />
              <p id="discount-hint" className="hint">
                Above this, only the owner or a director can issue.
              </p>
            </div>
            <div className="field">
              <label htmlFor="lut_number">Export LUT number</label>
              <input id="lut_number" name="lut_number" maxLength={50} defaultValue={settings?.lut_number ?? ""} aria-describedby="lut-hint" />
              <p id="lut-hint" className="hint">
                {settings?.lut_number && settings.lut_fy !== fy
                  ? `This one was for ${settings.lut_fy}. Until you enter the one for ${fy}, exports are charged IGST.`
                  : `Letter of undertaking for ${fy}. With it, exports are invoiced without tax.`}
              </p>
            </div>
          </div>
          <div className="choices field">
            <label>
              <input type="checkbox" name="remind_buyers" value="yes" defaultChecked={settings?.remind_buyers} /> Remind buyers by email: 3 days before a payment is due, and
              1, 7, 14 and 30 days after
            </label>
          </div>
          <div className="choices field">
            <label>
              <input type="checkbox" name="margin_scheme" value="yes" defaultChecked={settings?.margin_scheme} aria-describedby="margin-hint" /> Our accountant has agreed that we may use the margin
              scheme for second-hand works
            </label>
          </div>
          <p id="margin-hint" className="hint">
            GST is then charged on the difference between the price and what the gallery paid. You choose it for each line of an invoice. It is only for works the gallery bought and resells itself,
            with no GST credit claimed on the purchase, never for consigned ones. The buyer and anyone who sees the invoice can work out what you paid.
          </p>
          <div className="field">
            <label htmlFor="payment_details">Payment details printed on documents</label>
            <textarea id="payment_details" name="payment_details" rows={4} maxLength={1000} defaultValue={settings?.payment_details ?? ""} placeholder="Bank, account number, IFSC, UPI" />
          </div>
          <button type="submit">Save</button>
        </ActionForm>
      </section>

      <section className="card stack" aria-labelledby="numbers">
        <h2 id="numbers">Numbering</h2>
        <p>
          Documents number themselves without gaps, for each GSTIN and financial year, such as INV/{fy.slice(2)}/0001. A number is given only when a document is
          issued.
        </p>
        {series.length > 0 && (
          <ul>
            {series.map((s) => (
              <li key={s.gstin + s.fy + s.kind}>
                {KINDS[s.kind]}, {s.fy}
                {s.gstin && `, ${s.gstin}`}: {s.next_no - 1} issued
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card stack" aria-labelledby="limits">
        <h2 id="limits">Legal limits we apply</h2>
        <ul>
          {limits.filter((l) => l.code in LIMITS).map((l) => (
            <li key={l.code}>
              {LIMITS[l.code]} {money(l.value_minor)} <span className="hint">({l.source})</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
