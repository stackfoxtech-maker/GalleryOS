import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { HoldTable, type Hold } from "./hold-table";

export const metadata: Metadata = { title: "Holds · Gallery OS" };

/** S-SAL-01 holds, the next to end first. shortcut: the offers tab comes with offers. */
export default async function HoldsPage({ searchParams }: { searchParams: Promise<{ past?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("sales.hold.write")) redirect("/app");
  const past = Boolean((await searchParams).past);
  const { holds } = await api<{ holds: Hold[] }>(`/v1/holds${past ? "?past=1" : ""}`, { tenant: gallery.id });

  return (
    <>
      <h1>Holds</h1>
      <nav aria-label="Which holds" className="filters">
        <Link href="/app/holds" aria-current={past ? undefined : "page"}>
          Current
        </Link>
        <Link href="/app/holds?past=1" aria-current={past ? "page" : undefined}>
          Past
        </Link>
      </nav>
      {holds.length > 0 ? (
        <HoldTable holds={holds} past={past} />
      ) : (
        <section className="card">
          <h2>{past ? "No past holds" : "No works on hold"}</h2>
          <p>
            To hold a work, open it in the <Link href="/app/inventory">inventory</Link> or answer an enquiry in the <Link href="/app/inbox">inbox</Link>.
          </p>
        </section>
      )}
    </>
  );
}
