import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, waited, when } from "../../../lib/admin";
import { ActionForm } from "../../app/action-form";
import { createListing } from "../actions";
import { ListingFields } from "./fields";

export const metadata: Metadata = { title: "Claims · Admin" };

interface Claims {
  open: { id: string; name: string; city: string | null; claims: number; waiting: number; removals: number; since: string; disputed: boolean }[];
  recent: { id: string; name: string; gallery: string; decided_at: string; reversible_until: string }[];
  unclaimed: number;
}

/** S-ADM-03: listings with a claim, a dispute or a removal request, oldest first. */
export default async function ClaimsPage() {
  const { open, recent, unclaimed } = await adminApi<Claims>("/claims");
  return (
    <>
      <h1>Claims and disputes</h1>
      {open.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Listing</th>
              <th scope="col">To decide</th>
              <th scope="col">Waiting for</th>
            </tr>
          </thead>
          <tbody>
            {open.map((l) => (
              <tr key={l.id}>
                <td>
                  <Link href={`/admin/claims/${l.id}`}>{l.name}</Link>
                  {l.city && `, ${l.city}`}
                </td>
                <td>{[l.disputed ? "Dispute" : l.waiting ? "Claim" : l.claims ? "Waiting for proof" : null, l.removals && "Removal request"].filter(Boolean).join(", ")}</td>
                <td data-label="Waiting for: ">{waited(l.since)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Nothing is waiting.</p>
      )}
      {recent.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent">Transfers that can still be reversed</h2>
          <ul className="plain-list">
            {recent.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/claims/${r.id}`}>{r.name}</Link> to {r.gallery}{" "}
                <span className="hint">
                  {when(r.decided_at)}, until {when(r.reversible_until)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card stack" aria-labelledby="new">
        <h2 id="new">Add an unclaimed listing</h2>
        <p className="hint">Public business facts only. Never copy text, pictures or prices from another site. There are {unclaimed} unclaimed listings now.</p>
        <ActionForm action={createListing}>
          <ListingFields />
          <button type="submit">Add</button>
        </ActionForm>
      </section>
    </>
  );
}
