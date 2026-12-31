import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { day, KIND_LABELS, money, STATUS_LABELS, type Invoice } from "./invoice";

export const metadata: Metadata = { title: "Invoices · Gallery OS" };

type Row = Pick<Invoice, "id" | "kind" | "number" | "status" | "buyer_name" | "total_minor" | "due_on" | "issued_at"> & { created_at: string; paid_minor: number | null; overdue: boolean };

/** S-SAL-02 invoices. shortcut: no ageing buckets or automatic reminders. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ kind?: string; status?: string; before?: string }> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !(can("sales.invoice.draft") || can("finance.report.read"))) redirect("/app");
  const { kind, status, before } = await searchParams;
  const query = new URLSearchParams(Object.entries({ kind, status: status === "overdue" ? "" : status, overdue: status === "overdue" ? "1" : "", before }).filter((e): e is [string, string] => Boolean(e[1])));
  const { invoices, next } = await api<{ invoices: Row[]; next: string | null }>(`/v1/invoices?${query}`, { tenant: gallery.id });

  return (
    <>
      <div className="page-head">
        <h1>Invoices</h1>
        {can("sales.invoice.draft") && (
          <Link href="/app/invoices/new" className="button">
            New document
          </Link>
        )}
      </div>
      <form className="filters">
        <label htmlFor="kind" className="visually-hidden">
          Kind
        </label>
        <select id="kind" name="kind" defaultValue={kind ?? ""}>
          <option value="">Every kind</option>
          {Object.entries(KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <label htmlFor="status" className="visually-hidden">
          Status
        </label>
        <select id="status" name="status" defaultValue={status ?? ""}>
          <option value="">Any status</option>
          <option value="overdue">Overdue</option>
          {(["draft", "issued", "part_paid", "paid", "cancelled"] as const).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <button type="submit" className="button-quiet">
          Show
        </button>
      </form>
      {invoices.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Document</th>
              <th scope="col">Buyer</th>
              <th scope="col">Total</th>
              <th scope="col">Status</th>
              <th scope="col">Date</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((i) => (
              <tr key={i.id}>
                <td>
                  <Link href={`/app/invoices/${i.id}`}>{i.number ?? `${KIND_LABELS[i.kind]} draft`}</Link>
                  {i.number && <span className="hint"> · {KIND_LABELS[i.kind]}</span>}
                </td>
                <td>{i.buyer_name}</td>
                <td>{money(i.total_minor)}</td>
                <td>
                  {STATUS_LABELS[i.status]}
                  {i.status === "part_paid" && `, ${money(i.total_minor - i.paid_minor!)} owed`}
                  {i.overdue && <span className="error"> Overdue since {day(i.due_on!)}</span>}
                </td>
                <td>{day(i.issued_at ?? i.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <section className="card">
          <h2>{kind || status ? "Nothing matches" : "No documents yet"}</h2>
          <p>Quotes, proformas, invoices and credit notes appear here.</p>
        </section>
      )}
      {next && (
        <p>
          <Link href={`/app/invoices?${new URLSearchParams({ ...(kind && { kind }), ...(status && { status }), before: next })}`}>More documents</Link>
        </p>
      )}
    </>
  );
}
