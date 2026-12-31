import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, when } from "../../../../lib/admin";
import { Tabs } from "../tabs";

export const metadata: Metadata = { title: "Audit log · Admin" };

const TOPICS = {
  tenant: "Suspending and restoring",
  verification: "Verification",
  listing: "Listings",
  moderation: "Moderation",
  grievance: "Grievances",
  support: "Support access",
  home: "Home page",
  flag: "Switches",
  reference: "Reference data",
  staff: "Staff",
  account: "Authenticators reset",
};
interface Entry {
  id: string;
  at: string;
  action: string;
  entity: string;
  entity_id: string;
  diff: Record<string, unknown> | null;
  person: string | null;
  gallery: string | null;
}

/** S-ADM-10 "platform audit log". A wrong filter (an odd date in the address) is a 404, like any page that is not there. */
export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { topic, person, gallery, from, to, before } = await searchParams;
  const query = Object.fromEntries(Object.entries({ topic, person, gallery, from, to }).filter((e): e is [string, string] => Boolean(e[1])));
  const log = await adminApi<{ entries: Entry[]; next: string | null; people: { id: string; name: string }[] }>(`/system/audit?${new URLSearchParams({ ...query, ...(before && { before }) })}`);
  return (
    <>
      <h1>System</h1>
      <Tabs at="/admin/system/audit" />
      <p>What Gallery OS staff did. What a gallery&apos;s own people do is in that gallery&apos;s log, which staff cannot read.</p>
      <form className="filters">
        <select name="topic" defaultValue={topic ?? ""} aria-label="About">
          <option value="">Everything</option>
          {Object.entries(TOPICS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select name="person" defaultValue={person ?? ""} aria-label="Person">
          <option value="">Anyone</option>
          {log.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input name="gallery" type="search" defaultValue={gallery} aria-label="Gallery" placeholder="Gallery" maxLength={100} />
        <label className="hint">
          From <input name="from" type="date" defaultValue={from} />
        </label>
        <label className="hint">
          To <input name="to" type="date" defaultValue={to} />
        </label>
        <button type="submit" className="button-quiet">
          Search
        </button>
      </form>
      {log.entries.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">What</th>
            </tr>
          </thead>
          <tbody>
            {log.entries.map((e) => (
              <tr key={e.id}>
                <td>{when(e.at)}</td>
                <td>
                  <strong>{e.person ?? "The system"}</strong> {e.action.replace(".", ": ").replaceAll("_", " ")}
                  {e.gallery && ` (${e.gallery})`}
                  <details>
                    <summary>Details</summary>
                    <pre className="hint" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                      {`${e.entity} ${e.entity_id}\n${e.diff ? JSON.stringify(e.diff, null, 1) : ""}`}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">Nothing matches.</p>
      )}
      {log.next && (
        <p>
          <Link href={`/admin/system/audit?${new URLSearchParams({ ...query, before: log.next })}`}>Earlier</Link>
        </p>
      )}
    </>
  );
}
