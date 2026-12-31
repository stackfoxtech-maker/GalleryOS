import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { endingSoon, HoldTable, type Hold } from "./hold-table";
import { Tabs } from "./tabs";

export const metadata: Metadata = { title: "Holds · Gallery OS" };

/** S-SAL-01 holds, the next to end first. */
export default async function HoldsPage({ searchParams }: { searchParams: Promise<{ past?: string; ending?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("sales.hold.write")) redirect("/app");
  const query = await searchParams;
  const past = Boolean(query.past);
  const ending = !past && Boolean(query.ending);
  const found = await api<{ holds: Hold[] }>(`/v1/holds${past ? "?past=1" : ""}`, { tenant: gallery.id });
  const holds = ending ? found.holds.filter(endingSoon) : found.holds;

  return (
    <>
      <h1>Holds</h1>
      <Tabs here={past ? "/app/holds?past=1" : "/app/holds"} permissions={gallery.permissions} />
      {ending && (
        <p>
          Only those ending within a day. <Link href="/app/holds">See all holds</Link>
        </p>
      )}
      {holds.length > 0 ? (
        <HoldTable holds={holds} past={past} />
      ) : (
        <section className="card">
          <h2>{past ? "No past holds" : ending ? "No holds end within a day" : "No works on hold"}</h2>
          <p>
            To hold a work, open it in the <Link href="/app/inventory">inventory</Link> or answer an enquiry in the <Link href="/app/inbox">inbox</Link>.
          </p>
        </section>
      )}
    </>
  );
}
