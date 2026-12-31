import type { Metadata } from "next";
import Link from "next/link";
import { adminApi } from "../../../../lib/admin";
import { GalleryHead, Overview, Visit, type Gallery } from "../../../(public)/g/[slug]/gallery";
import { BusinessFacts, DecisionForm, PastDecisions, type Business, type Past } from "../../verification/review";

export const metadata: Metadata = { title: "Listing · Admin" };

interface Listing {
  id: string;
  tenant_id: string;
  waiting: boolean;
  version: number;
  proposed: Gallery;
  current: { name: string; city: string | null; places: { name: string | null; address: string | null; city: string | null }[] } | null;
  business: Business;
  history: Past[];
  checks: Record<string, string>;
}

/** S-ADM-02 for a listing: a new one, or a new name or address on a public one. */
export default async function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const l = await adminApi<Listing>(`/listings/${encodeURIComponent((await params).id)}`);
  return (
    <>
      <p className="hint">
        <Link href="/admin/verification">Verification</Link>
      </p>
      <h1>{l.proposed.name}</h1>
      {l.current && l.waiting && (
        <section className="card stack" aria-labelledby="now">
          <h2 id="now">Public now</h2>
          <p>{[l.current.name, l.current.city].filter(Boolean).join(", ")}</p>
          <ul>
            {l.current.places
              .filter((p) => p.address)
              .map((p, i) => (
                <li key={i}>{[p.name, p.address, p.city].filter(Boolean).join(", ")}</li>
              ))}
          </ul>
        </section>
      )}
      <section className="card stack" aria-labelledby="proposed">
        <h2 id="proposed">{l.waiting ? "As it will look" : "The listing"}</h2>
        <GalleryHead gallery={l.proposed} />
        <Overview gallery={{ ...l.proposed, latest: [] }} />
        <Visit gallery={l.proposed} />
      </section>
      <BusinessFacts business={l.business} />
      {l.waiting ? <DecisionForm path={`/listings/${l.id}`} checks={l.checks} version={l.version} askMore={false} /> : <p>Nothing is waiting for a decision here.</p>}
      <PastDecisions history={l.history} />
    </>
  );
}
