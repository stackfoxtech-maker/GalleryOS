import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { Tabs } from "../holds/tabs";
import { OfferTable, type Offer } from "./offer";

export const metadata: Metadata = { title: "Offers · Gallery OS" };

/** S-SAL-01 offers, the next to run out first. */
export default async function OffersPage({ searchParams }: { searchParams: Promise<{ closed?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("sales.offer.write")) redirect("/app");
  const closed = Boolean((await searchParams).closed);
  const { offers } = await api<{ offers: Offer[] }>(`/v1/offers${closed ? "?closed=1" : ""}`, { tenant: gallery.id });

  return (
    <>
      <h1>Offers</h1>
      <Tabs here={closed ? "/app/offers?closed=1" : "/app/offers"} permissions={gallery.permissions} />
      {offers.length > 0 ? (
        <OfferTable offers={offers} />
      ) : (
        <section className="card">
          <h2>{closed ? "No past offers" : "No open offers"}</h2>
          <p>
            When a collector names a price, open the work in the <Link href="/app/inventory">inventory</Link> or their enquiry in the <Link href="/app/inbox">inbox</Link> and add the offer.
          </p>
        </section>
      )}
    </>
  );
}
