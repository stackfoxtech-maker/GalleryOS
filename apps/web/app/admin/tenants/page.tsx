import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, when } from "../../../lib/admin";
import { pageOf } from "../../../lib/public";
import { Pages } from "../../(public)/work-card";
import { LEVELS, STATUS, type Tenant } from "./tenant";

export const metadata: Metadata = { title: "Galleries · Admin" };

/** S-ADM-01 galleries and health. shortcut: no plan column until billing exists (S-ADM-09, R2a). */
export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const { q = "", status = "", page } = await searchParams;
  const n = pageOf(page);
  const query = new URLSearchParams({ ...(q && { q }), ...(status && { status }) });
  const { galleries, more, totals } = await adminApi<{ galleries: Tenant[]; more: boolean; totals: { status: string; n: number }[] }>(`/tenants?${new URLSearchParams([...query, ["page", String(n)]])}`);
  return (
    <>
      <h1>Galleries</h1>
      <p className="hint">{totals.map((t) => `${STATUS[t.status]}: ${t.n}`).join(" · ")}</p>
      <form className="filters">
        <input name="q" type="search" defaultValue={q} aria-label="Name or city" placeholder="Name or city" />
        <select name="status" defaultValue={status} aria-label="Status">
          <option value="">Any status</option>
          {Object.entries(STATUS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit" className="button-quiet">
          Search
        </button>
      </form>
      {galleries.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Gallery</th>
              <th scope="col">Status</th>
              <th scope="col">Level</th>
              <th scope="col">People</th>
              <th scope="col">Works (public)</th>
              <th scope="col">Last active</th>
              <th scope="col">To set up</th>
            </tr>
          </thead>
          <tbody>
            {galleries.map((g) => (
              <tr key={g.id}>
                <td>
                  <Link href={`/admin/tenants/${g.id}`}>{g.name}</Link>
                  <br />
                  <span className="hint">{g.city ?? "No city"}</span>
                </td>
                <td data-label="Status: ">
                  {STATUS[g.status]}
                  {g.failed_emails > 0 && <span className="error"> {g.failed_emails} emails failed</span>}
                </td>
                <td data-label="Level: ">{LEVELS[g.verification_level]}</td>
                <td data-label="People: ">{g.members}</td>
                <td data-label="Works (public): ">
                  {g.works} ({g.public_works})
                </td>
                <td data-label="Last active: ">{g.last_active ? when(g.last_active) : "Never"}</td>
                <td data-label="To set up: ">{g.setup.join(", ") || "Done"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No galleries match.</p>
      )}
      <Pages page={n} more={more} href={`/admin/tenants${query.size ? `?${query}` : ""}`} />
    </>
  );
}
