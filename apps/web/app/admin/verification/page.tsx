import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, waited } from "../../../lib/admin";
import { LEVELS } from "../tenants/tenant";

export const metadata: Metadata = { title: "Verification · Admin" };

interface Queue {
  listings: { id: string; name: string; city: string | null; change: boolean; since: string }[];
  requests: { id: string; name: string; level: number; status: string; since: string; second_needed: boolean; reviewer: string | null }[];
}

/** S-ADM-02: everything that waits for a reviewer, oldest first. */
export default async function VerificationPage() {
  const { listings, requests } = await adminApi<Queue>("/verification");
  const rows = [
    ...listings.map((l) => ({ key: l.id, href: `/admin/listings/${l.id}`, name: l.name, what: l.change ? "New name or address" : "New listing", since: l.since, state: "Waiting" })),
    ...requests.map((r) => ({
      key: r.id,
      href: `/admin/verification/${r.id}`,
      name: r.name,
      what: `${LEVELS[r.level]} documents`,
      since: r.since,
      state: r.status === "in_review" ? `With ${r.reviewer}` : r.second_needed ? "Waiting for a second person" : "Waiting",
    })),
  ].sort((a, b) => a.since.localeCompare(b.since));
  return (
    <>
      <h1>Verification</h1>
      {rows.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Gallery</th>
              <th scope="col">To check</th>
              <th scope="col">Waiting for</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>
                  <Link href={r.href}>{r.name}</Link>
                </td>
                <td>{r.what}</td>
                <td data-label="Waiting for: ">{waited(r.since)}</td>
                <td>{r.state}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Nothing is waiting.</p>
      )}
    </>
  );
}
