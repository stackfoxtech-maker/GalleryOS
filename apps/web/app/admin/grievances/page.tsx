import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, left, when } from "../../../lib/admin";
import { OUTCOMES } from "../../../lib/grievance";
import { GRIEVANCES } from "../../../lib/moderation";
import { ActionForm } from "../../app/action-form";
import { enterGrievance } from "../actions";

export const metadata: Metadata = { title: "Grievances · Admin" };

interface Row {
  id: string;
  number: string;
  kind: string;
  legal: boolean;
  name: string;
  body: string;
  status: "received" | "acknowledged" | "resolved" | "appealed";
  due_at: string;
  created_at: string;
  outcome: string | null;
  resolved_at: string | null;
  held: boolean;
}
const STATUS = { received: "Received", acknowledged: "In review", resolved: "Answered", appealed: "Appeal" };

/** S-ADM-05: complaints, takedown requests and authority requests, the next deadline first. */
export default async function GrievancesPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const resolved = (await searchParams).show === "resolved";
  const rows = await adminApi<Row[]>(`/grievances?show=${resolved ? "resolved" : "open"}`);
  const month = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" }).slice(0, 7);
  return (
    <>
      <h1>Grievances and legal requests</h1>
      <nav className="filters" aria-label="Tickets">
        <Link href="/admin/grievances" aria-current={resolved ? undefined : "page"}>
          To answer
        </Link>
        <Link href="/admin/grievances?show=resolved" aria-current={resolved ? "page" : undefined}>
          Answered
        </Link>
      </nav>
      {rows.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Ticket</th>
              <th scope="col">About</th>
              <th scope="col">State</th>
              <th scope="col">{resolved ? "Outcome" : "Time left"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.id}>
                <td>
                  <Link href={`/admin/grievances/${g.id}`}>{g.number}</Link>
                  <br />
                  <span className="hint">
                    {g.name}, {when(g.created_at)}
                  </span>
                </td>
                <td>
                  {g.legal ? <strong>{g.kind}</strong> : g.kind}
                  <p className="hint">{g.body}</p>
                </td>
                <td>
                  {STATUS[g.status]}
                  {g.held && ", legal hold"}
                </td>
                <td data-label={resolved ? "Outcome: " : "Time left: "}>{resolved ? OUTCOMES[g.outcome!] : <span className={Date.parse(g.due_at) < Date.now() ? "error" : undefined}>{left(g.due_at)}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>{resolved ? "Nothing has been answered yet." : "Nothing is waiting."}</p>
      )}
      <section className="card stack" aria-labelledby="register">
        <h2 id="register">Register</h2>
        <p>Every ticket of one month with its times and outcome, without names or texts.</p>
        <form action="/admin/grievances/register" className="row-actions">
          <div>
            <label htmlFor="month">Month</label>
            <input id="month" name="month" type="month" defaultValue={month} pattern="20\d\d-\d\d" required />
          </div>
          <button className="button-quiet">Download</button>
        </form>
      </section>
      <details className="card">
        <summary>Add one that came by email, letter or from an authority</summary>
        <ActionForm action={enterGrievance}>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="source">Came by</label>
              <select id="source" name="source">
                <option value="email">Email</option>
                <option value="letter">Letter</option>
                <option value="authority">A court or authority</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="kind">About</label>
              <select id="kind" name="kind" defaultValue="other">
                {Object.entries(GRIEVANCES).map(([value, g]) => (
                  <option key={value} value={value}>
                    {g.label} ({g.time})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="url">Address of the page</label>
              <input id="url" name="url" maxLength={500} />
            </div>
            <div className="field">
              <label htmlFor="name">From</label>
              <input id="name" name="name" maxLength={120} required />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" maxLength={254} />
            </div>
            <div className="field">
              <label htmlFor="phone">Phone</label>
              <input id="phone" name="phone" maxLength={30} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="body">What they wrote</label>
            <textarea id="body" name="body" rows={5} maxLength={5000} required />
          </div>
          <button type="submit">Add</button>
        </ActionForm>
      </details>
    </>
  );
}
