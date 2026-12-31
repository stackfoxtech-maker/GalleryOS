import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { day, KIND_LABELS, money, STATUS_LABELS, type Invoice } from "./invoice";

export const metadata: Metadata = { title: "Invoices · Gallery OS" };

type Row = Pick<Invoice, "id" | "kind" | "number" | "status" | "buyer_name" | "total_minor" | "due_on" | "issued_at"> & { created_at: string; paid_minor: number | null; overdue_since: string | null };

interface Summary {
  drafts: { count: number; amount_minor: number };
  ages: { from_days: number; count: number; amount_minor: number }[];
  paid: { count: number; amount_minor: number; fy: string };
}
const AGES: Record<string, string> = { "0": "Not due yet", "1": "1 to 30 days late", "31": "31 to 60 days late", "61": "61 to 90 days late", "91": "Over 90 days late" };
const documents = (n: number) => `${n} ${n === 1 ? "invoice" : "invoices"}`;

/** S-SAL-02 invoices: totals, ageing (FIN-022) and every document. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ kind?: string; status?: string; age?: string; q?: string; before?: string }> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !(can("sales.invoice.draft") || can("finance.report.read"))) redirect("/app");
  const { kind, status, age, q, before } = await searchParams;
  const kept = Object.fromEntries(Object.entries({ kind, status, age, q }).filter((e): e is [string, string] => Boolean(e[1])));
  const { status: _, ...rest } = kept;
  const query = new URLSearchParams({ ...rest, ...(status === "overdue" ? { overdue: "1" } : status && { status }), ...(before && { before }) });
  const [{ invoices, next }, summary] = await Promise.all([
    api<{ invoices: Row[]; next: string | null }>(`/v1/invoices?${query}`, { tenant: gallery.id }),
    before ? null : api<Summary>("/v1/invoices/summary", { tenant: gallery.id }),
  ]);
  const late = summary?.ages.filter((a) => a.from_days > 0) ?? [];
  const total = (ages: Summary["ages"]) => ages.reduce((n, a) => n + a.amount_minor, 0);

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
      {summary && (
        <>
          <dl className="figures">
            <div className="card">
              <dt>Drafts</dt>
              <dd>{money(summary.drafts.amount_minor)}</dd>
              <dd className="hint">
                <Link href="/app/invoices?kind=tax_invoice&status=draft">{documents(summary.drafts.count)}</Link>
              </dd>
            </div>
            <div className="card">
              <dt>Owed by buyers</dt>
              <dd>{money(total(summary.ages))}</dd>
            </div>
            <div className="card">
              <dt>Of which overdue</dt>
              <dd>{money(total(late))}</dd>
              <dd className="hint">
                <Link href="/app/invoices?status=overdue">See overdue invoices</Link>
              </dd>
            </div>
            <div className="card">
              <dt>Paid in {summary.paid.fy}</dt>
              <dd>{money(summary.paid.amount_minor)}</dd>
              <dd className="hint">On {documents(summary.paid.count)}</dd>
            </div>
          </dl>
          {total(late) > 0 && (
            <section className="card" aria-labelledby="ages">
              <h2 id="ages">How late</h2>
              <table className="small-table">
                <thead>
                  <tr>
                    <th scope="col">Age</th>
                    <th scope="col">Invoices</th>
                    <th scope="col" className="num">
                      Owed
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {summary.ages.map((a) => (
                    <tr key={a.from_days}>
                      <td>{AGES[a.from_days]}</td>
                      <td>{a.count > 0 ? <Link href={`/app/invoices?age=${a.from_days}`}>{documents(a.count)}</Link> : "None"}</td>
                      <td className="num">{money(a.amount_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
      <form className="filters">
        <label htmlFor="q" className="visually-hidden">
          Number or buyer
        </label>
        <input id="q" name="q" type="search" placeholder="Number or buyer" maxLength={100} defaultValue={q ?? ""} />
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
        <label htmlFor="age" className="visually-hidden">
          Age
        </label>
        <select id="age" name="age" defaultValue={age ?? ""}>
          <option value="">Any age</option>
          {Object.entries(AGES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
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
                  {i.overdue_since && <span className="error"> Overdue since {day(i.overdue_since)}</span>}
                </td>
                <td>{day(i.issued_at ?? i.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <section className="card">
          <h2>{Object.keys(kept).length ? "Nothing matches" : "No documents yet"}</h2>
          <p>Quotes, proformas, invoices and credit notes appear here.</p>
        </section>
      )}
      {next && (
        <p>
          <Link href={`/app/invoices?${new URLSearchParams({ ...kept, before: next })}`}>More documents</Link>
        </p>
      )}
    </>
  );
}
