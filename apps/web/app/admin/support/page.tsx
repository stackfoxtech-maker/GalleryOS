import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, when } from "../../../lib/admin";
import { seen, stateOf, type Grant } from "../../../lib/support";

export const metadata: Metadata = { title: "Support access · Admin" };

/** S-ADM-08: who asked to look at which gallery, and what came of it. */
export default async function SupportPage() {
  const { grants } = await adminApi<{ grants: (Grant & { gallery: string; mine: boolean })[] }>("/support-grants");
  return (
    <>
      <h1>Support access</h1>
      <p>
        To ask for access, <Link href="/admin/tenants">find the gallery</Link>. Its owner decides. You can look but not change anything, and every request you make is kept.
      </p>
      {grants.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Gallery and ticket</th>
              <th scope="col">Who</th>
              <th scope="col">State</th>
              <th scope="col">What</th>
              <th scope="col">Asked</th>
            </tr>
          </thead>
          <tbody>
            {grants.map((g) => (
              <tr key={g.id}>
                <td>
                  <Link href={`/admin/support/${g.id}`}>{g.gallery}</Link>
                  <br />
                  <span className="hint">{g.ticket}</span>
                </td>
                <td data-label="Who: ">{g.mine ? "You" : g.agent}</td>
                <td data-label="State: ">
                  {stateOf(g)}
                  {g.emergency && <span className="error"> Emergency</span>}
                </td>
                <td data-label="What: ">{seen(g.scopes)}</td>
                <td data-label="Asked: ">{when(g.requested_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">Nobody has asked yet.</p>
      )}
    </>
  );
}
