import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { day } from "../../invoices/invoice";
import { Columns } from "../columns";
import { periods, REPORT_READERS, show, type Kind, type Report } from "../report";

export const metadata: Metadata = { title: "Report · Gallery OS" };

const NUMERIC: Kind[] = ["money", "count", "hours", "percent"];

/** S-RPT-01: one report. Every row opens its record, and every table downloads as CSV. */
export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ from?: string; to?: string; location_id?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.some((p) => REPORT_READERS.includes(p))) redirect("/app");
  const [{ key }, q] = [await params, await searchParams];
  const path = `/app/reports/${encodeURIComponent(key)}`;
  const chosen = new URLSearchParams(Object.entries({ from: q.from, to: q.to, location_id: q.location_id }).filter((e): e is [string, string] => typeof e[1] === "string" && Boolean(e[1])));
  let r: Report | null = null;
  let problem = "";
  try {
    r = await api<Report>(`/v1/reports/${encodeURIComponent(key)}?${chosen}`, { tenant: gallery.id });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    if (e.status === 403) redirect("/app/reports");
    if (!chosen.size) notFound();
    problem = e.message;
  }
  if (!r) {
    return (
      <>
        <h1>Report</h1>
        <p className="error">{problem}</p>
        <p>
          <Link href={path}>Start again</Link>
        </p>
      </>
    );
  }
  const filter = { ...(r.dated && { from: r.from, to: r.to }), ...(r.location_id && { location_id: r.location_id }) };
  const places = gallery.locations.filter((l) => l.kind === "gallery" || l.kind === "storage");
  const place = gallery.locations.find((l) => l.id === r.location_id)?.name;

  return (
    <>
      <p>
        <Link href="/app/reports">All reports</Link>
      </p>
      <h1>{r.title}</h1>
      {(r.dated || (r.located && places.length > 1)) && (
        <form method="get" className="row-actions no-print">
          {r.dated && (
            <>
              <div className="field">
                <label htmlFor="from">From</label>
                <input id="from" name="from" type="date" defaultValue={r.from} max={r.today} required />
              </div>
              <div className="field">
                <label htmlFor="to">To</label>
                <input id="to" name="to" type="date" defaultValue={r.to} required />
              </div>
            </>
          )}
          {r.located && places.length > 1 && (
            <div className="field">
              <label htmlFor="location_id">Location</label>
              <select id="location_id" name="location_id" defaultValue={r.location_id ?? ""}>
                <option value="">All locations</option>
                {places.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <button type="submit" className="button-quiet">
              Show
            </button>
          </div>
        </form>
      )}
      {r.dated && (
        <nav className="filters no-print" aria-label="Periods">
          {periods(r.today).map((p) => (
            <Link key={p.label} href={`${path}?${new URLSearchParams({ ...filter, from: p.from, to: p.to })}`} aria-current={p.from === r.from && p.to === r.to ? "page" : undefined}>
              {p.label}
            </Link>
          ))}
        </nav>
      )}
      <p className="hint">
        {r.dated ? `${day(r.from)} to ${day(r.to)}` : `As of today, ${day(r.today)}`}
        {place && `, ${place} only`}
        {r.own && ", for your own contacts and those without an advisor"}
      </p>
      <dl className="figures">
        {r.figures.map((f) => (
          <div key={f.label} className="card">
            <dt>{f.label}</dt>
            <dd>{f.value === null ? "Too few" : show(f.value, f.kind)}</dd>
          </div>
        ))}
      </dl>
      {r.ledger && (
        <p className={r.ledger.matches ? "hint" : "error"}>
          {r.ledger.matches ? "The ledger has the same total" : "The ledger has another total. Tell Gallery OS support"}: {r.ledger.label} {show(r.ledger.minor, "money")}.
        </p>
      )}
      {r.trend && <Columns trend={r.trend} />}
      {r.tables.map((t, i) => (
        <section key={t.title} className="card" aria-labelledby={`table-${i}`}>
          <div className="page-head">
            <h2 id={`table-${i}`}>{t.title}</h2>
            {t.count > 0 && (
              <a href={`${path}/csv?${new URLSearchParams({ ...filter, table: String(i) })}`} download className="no-print">
                Download CSV<span className="visually-hidden"> of {t.title}</span>
              </a>
            )}
          </div>
          {t.count === 0 ? (
            <p>Nothing here.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  {t.columns.map((c) => (
                    <th key={c.label} scope="col" className={NUMERIC.includes(c.kind) ? "num" : undefined}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((row, n) => (
                  <tr key={n}>
                    {row.cells.map((cell, k) => {
                      const { label, kind } = t.columns[k]!;
                      return (
                        <td key={label} data-label={k === 0 ? undefined : `${label}: `} className={NUMERIC.includes(kind) ? "num" : undefined}>
                          {k === 0 && row.href ? <Link href={row.href}>{show(cell, kind)}</Link> : show(cell, kind)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {t.count > t.rows.length && (
            <p className="hint">
              The first {t.rows.length} of {t.count}. The CSV has all.
            </p>
          )}
        </section>
      ))}
      {r.notes.map((n) => (
        <p key={n} className="hint">
          {n}
        </p>
      ))}
    </>
  );
}
