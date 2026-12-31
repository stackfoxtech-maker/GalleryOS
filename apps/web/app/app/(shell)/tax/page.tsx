import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { day, money } from "../invoices/invoice";
import { lockMonth } from "./actions";

export const metadata: Metadata = { title: "Tax and exports · Gallery OS" };

interface Totals {
  count: number;
  /** What GST is charged on; the ledger has the whole price as sales. */
  gst_value_minor: number;
  cgst_minor: number;
  sgst_minor: number;
  igst_minor: number;
}
interface Report {
  month: string;
  gstin: string | null;
  gstins: string[];
  totals: { invoices: Totals; credit_notes: Totals };
  matches: boolean;
  lock: { by: string; at: string } | null;
  over: boolean;
  can_lock: boolean;
  hsn: { hsn: string; rate: number; qty: number; taxable_minor: number; cgst_minor: number; sgst_minor: number; igst_minor: number }[];
  credit_notes: { id: string; number: string; day: string; buyer_name: string; total_minor: number; invoice: string }[];
  checks: { text: string; href?: string }[];
}

const TAXES = [["cgst_minor", "CGST"], ["sgst_minor", "SGST"], ["igst_minor", "IGST"]] as const;
const COLUMNS = [["gst_value_minor", "Taxable"], ...TAXES] as const;
const HSN_COLUMNS = [["taxable_minor", "Taxable"], ...TAXES] as const;
const label = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

/** S-FIN-03: a month's GST, its checks, the files for the accountant, and the lock after filing. */
export default async function TaxPage({ searchParams }: { searchParams: Promise<{ month?: string; gstin?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("finance.ledger.read")) redirect("/app");
  const q = await searchParams;
  const now = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();
  const [year, m] = now.split("-").map(Number) as [number, number];
  const last = m === 1 ? `${year - 1}-12` : `${year}-${String(m - 1).padStart(2, "0")}`;
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(q.month ?? "") ? q.month! : last;
  let r: Report;
  try {
    r = await api(`/v1/reports/tax/${month}${q.gstin ? `?gstin=${encodeURIComponent(q.gstin)}` : ""}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) redirect("/app");
    if (e instanceof ApiError && e.status === 400) redirect("/app/tax");
    throw e;
  }
  const file = (kind: string) => `/app/tax/${kind}?${new URLSearchParams({ month, ...(kind === "gstr1" && { gstin: r.gstin! }) })}`;
  const net = (key: (typeof COLUMNS)[number][0]) => r.totals.invoices[key] - r.totals.credit_notes[key];

  return (
    <>
      <h1>Tax and exports</h1>
      <form method="get" className="row-actions">
        <div className="field">
          <label htmlFor="month">Month</label>
          <input id="month" name="month" type="month" defaultValue={month} max={now.slice(0, 7)} required />
        </div>
        {r.gstins.length > 1 && (
          <div className="field">
            <label htmlFor="gstin">GSTIN</label>
            <select id="gstin" name="gstin" defaultValue={r.gstin ?? undefined}>
              {r.gstins.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
        )}
        <button type="submit" className="button-quiet">
          Show
        </button>
      </form>
      {r.lock && (
        <p className="banner">
          Locked by {r.lock.by} on {day(r.lock.at)}. What still happens to this month counts in the next one.
        </p>
      )}
      <section className="card" aria-labelledby="summary">
        <h2 id="summary">
          {label(month)}
          {r.gstin && `, ${r.gstin}`}
        </h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Documents</th>
              {COLUMNS.map(([key, name]) => (
                <th key={key} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {([["Invoices", r.totals.invoices], ["Less credit notes", r.totals.credit_notes]] as const).map(([name, t]) => (
              <tr key={name}>
                <td>
                  {name}: {t.count}
                </td>
                {COLUMNS.map(([key, column]) => (
                  <td key={key} data-label={`${column}: `}>
                    {money(t[key])}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td>
                <strong>To report</strong>
              </td>
              {COLUMNS.map(([key, column]) => (
                <td key={key} data-label={`${column}: `}>
                  <strong>{money(net(key))}</strong>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        <p className={r.matches ? "hint" : "error"}>{r.matches ? "The ledger has the same totals." : "The ledger has other totals."}</p>
      </section>
      <section className="card" aria-labelledby="checks">
        <h2 id="checks">Before you file</h2>
        {r.checks.length === 0 ? (
          <p>Nothing to put right.</p>
        ) : (
          <ul>
            {r.checks.map((c) => (
              <li key={c.text}>{c.href ? <Link href={c.href}>{c.text}</Link> : c.text}</li>
            ))}
          </ul>
        )}
      </section>
      <section className="card stack" aria-labelledby="files">
        <h2 id="files">Files for the accountant</h2>
        <ul className="stack">
          {r.gstin && (
            <li>
              <a href={file("gstr1")} download>
                GSTR-1 sheets
              </a>
              <br />
              <span className="hint">One CSV for each part of the return: registered buyers, large and small sales to others, credit notes, exports, HSN and documents. Works sold under the margin scheme also get a record of what was paid for them.</span>
            </li>
          )}
          <li>
            <a href={file("tally")} download>
              Tally
            </a>
            <br />
            <span className="hint">All entries of the month, receipts and payouts too. Import 1-ledgers.xml first, then 2-vouchers.xml. Try them in a copy of your company first.</span>
          </li>
          <li>
            <a href={file("zoho")} download>
              Zoho Books
            </a>
            <br />
            <span className="hint">Invoices and credit notes as CSV.</span>
          </li>
        </ul>
        <p className="hint">Your accountant checks the figures and files the return. Gallery OS does not send anything to the GST portal.</p>
      </section>
      {r.hsn.length > 0 && (
        <section className="card" aria-labelledby="hsn">
          <h2 id="hsn">By HSN, credit notes taken off</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">HSN</th>
                <th scope="col">Rate</th>
                <th scope="col">Quantity</th>
                {HSN_COLUMNS.map(([key, name]) => (
                  <th key={key} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.hsn.map((h) => (
                <tr key={`${h.hsn} ${h.rate}`}>
                  <td data-label="HSN: ">{h.hsn || "None"}</td>
                  <td data-label="Rate: ">{h.rate}%</td>
                  <td data-label="Quantity: ">{h.qty}</td>
                  {HSN_COLUMNS.map(([key, column]) => (
                    <td key={key} data-label={`${column}: `}>
                      {money(h[key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {r.credit_notes.length > 0 && (
        <section className="card" aria-labelledby="notes">
          <h2 id="notes">Credit notes</h2>
          <ul>
            {r.credit_notes.map((n) => (
              <li key={n.id}>
                <Link href={`/app/invoices/${n.id}`}>{n.number}</Link> for {n.invoice}, {n.buyer_name}: {money(n.total_minor)} <span className="hint">· {day(n.day)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!r.lock && r.can_lock && r.over && (
        <section className="card" aria-labelledby="lock">
          <h2 id="lock">Lock {label(month)}</h2>
          <p>Do this once the returns are filed. It also locks every month before. A payment dated in a locked month then counts in the next open month. This cannot be undone.</p>
          <ActionForm action={lockMonth.bind(null, month)}>
            <div className="choices field">
              <label>
                <input type="checkbox" name="filed" value="yes" /> The returns for {label(month)} are filed
              </label>
            </div>
            <button type="submit">Lock the month</button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
