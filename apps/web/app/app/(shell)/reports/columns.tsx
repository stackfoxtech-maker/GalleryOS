import { monthName, show, type Report } from "./report";

/** The next round number at or above `n`: 1, 2, 2.5 or 5 times a power of ten. */
function round(n: number): number {
  const power = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 2.5, 5, 10].map((f) => f * power).find((f) => f >= n)!;
}

/** One column a month, with its amount on hover; the same numbers follow as a table. */
export function Columns({ trend }: { trend: NonNullable<Report["trend"]> }) {
  const values = trend.points.map((p) => p.value);
  const top = Math.max(...values) > 0 ? round(Math.max(...values)) : 0;
  const bottom = Math.min(...values) < 0 ? -round(-Math.min(...values)) : 0;
  const span = top - bottom || 1;
  const at = (v: number) => ((v - bottom) / span) * 100;
  const ticks = [...new Set([top, top / 2, 0, bottom])].filter((t) => trend.kind !== "count" || Number.isInteger(t));
  const axis = (v: number) =>
    trend.kind === "money" ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 }).format(v / 100) : String(v);
  const every = Math.ceil(trend.points.length / 12);
  return (
    <section className="card" aria-labelledby="trend">
      <h2 id="trend">{trend.title}</h2>
      <div className="columns" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} className={t === 0 ? "tick tick-zero" : "tick"} style={{ bottom: `${at(t)}%` }}>
            <span>{axis(t)}</span>
          </span>
        ))}
        <ol>
          {trend.points.map((p, i) => (
            <li key={p.month}>
              {p.value !== 0 && <span className={p.value < 0 ? "column column-minus" : "column"} style={{ bottom: `${at(Math.min(p.value, 0))}%`, height: `${(Math.abs(p.value) / span) * 100}%` }} />}
              <span className="tip">
                <strong>{show(p.value, trend.kind)}</strong> {monthName(p.month)}
              </span>
              {i % every === 0 && <span className="month">{monthName(p.month, "short")}</span>}
            </li>
          ))}
        </ol>
      </div>
      <details>
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col" className="num">
                {trend.kind === "money" ? "Amount" : "Number"}
              </th>
            </tr>
          </thead>
          <tbody>
            {trend.points.map((p) => (
              <tr key={p.month}>
                <td>{monthName(p.month)}</td>
                <td className="num">{show(p.value, trend.kind)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
