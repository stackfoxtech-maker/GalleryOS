import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { money } from "../invoices/invoice";
import { percent, STATE_LABELS, term } from "./agreement";

export const metadata: Metadata = { title: "Consignments · Gallery OS" };

interface Row {
  id: string;
  reference: string;
  party_name: string;
  starts_on: string;
  ends_on: string | null;
  state: keyof typeof STATE_LABELS;
  works: number;
  here: number;
  /** Not for people who only see that an agreement exists. */
  artist_share_bps?: number;
  value_minor?: number;
}

const TABS = { active: "Active", expiring: "Ending or works to return", waiting: "Drafts and signatures", closed: "Closed" } as const;
const EMPTY: Record<keyof typeof TABS, string> = {
  active: "No signed agreement runs at the moment. A consigned work can only be sold while one covers it.",
  expiring: "No agreement ends in the next 60 days, and no works of an ended one wait to go back.",
  waiting: "No drafts, and nothing waits for a signature.",
  closed: "Expired, ended and replaced agreements appear here.",
};

/** S-CSG-01. */
export default async function ConsignmentsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("consignment.agreement.read")) redirect("/app");
  const asked = (await searchParams).tab;
  const tab = asked && asked in TABS ? (asked as keyof typeof TABS) : "active";
  const { consignments } = await api<{ consignments: Row[] }>(`/v1/consignments?tab=${tab}`, { tenant: gallery.id });
  const full = consignments[0]?.value_minor !== undefined;

  return (
    <>
      <div className="page-head">
        <h1>Consignments</h1>
        {gallery.permissions.includes("consignment.agreement.write") && (
          <Link href="/app/consignments/new" className="button">
            New agreement
          </Link>
        )}
      </div>
      <nav className="filters" aria-label="Agreements">
        {Object.entries(TABS).map(([value, label]) => (
          <Link key={value} href={`/app/consignments?tab=${value}`} aria-current={value === tab ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {consignments.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Agreement</th>
              <th scope="col">With</th>
              <th scope="col">Works here</th>
              <th scope="col">Term</th>
              {full && <th scope="col">Their share</th>}
              {full && <th scope="col">Value held</th>}
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {consignments.map((c) => (
              <tr key={c.id}>
                <td>{full ? <Link href={`/app/consignments/${c.id}`}>{c.reference}</Link> : c.reference}</td>
                <td>{c.party_name}</td>
                <td>{c.here === c.works ? c.works : `${c.here} of ${c.works}`}</td>
                <td>{term(c)}</td>
                {full && <td>{percent(c.artist_share_bps!)}</td>}
                {full && <td>{money(c.value_minor!)}</td>}
                <td>{STATE_LABELS[c.state]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <section className="card">
          <h2>Nothing here</h2>
          <p>{EMPTY[tab]}</p>
        </section>
      )}
    </>
  );
}
