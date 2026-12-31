import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { day } from "../../invoices/invoice";
import { purpose, STATUS, type Challan } from "./challan";

export const metadata: Metadata = { title: "Challans · Gallery OS" };

const TABS = { out: "Out of the gallery", in: "Here for others", closed: "Closed" } as const;
const EMPTY = { out: "Nothing is out on a challan.", in: "No works of others are here on a challan.", closed: "Challans whose works are all back, sold or returned appear here." };

export type ChallanRow = Pick<Challan, "id" | "direction" | "number" | "reason" | "status" | "issued_on" | "due_back_on" | "party_name"> & { works: number; awaited: number; overdue: boolean };

/** S-CSG-03. */
export default async function ChallansPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("consignment.challan.read")) redirect("/app");
  const asked = (await searchParams).tab;
  const tab = asked && asked in TABS ? (asked as keyof typeof TABS) : "out";
  const { challans } = await api<{ challans: ChallanRow[] }>(`/v1/challans?tab=${tab}`, { tenant: gallery.id });

  return (
    <>
      <div className="page-head">
        <h1>Challans</h1>
        {gallery.permissions.includes("consignment.challan.write") && (
          <Link href="/app/consignments/challans/new" className="button">
            Works come in or go out
          </Link>
        )}
      </div>
      <nav className="filters" aria-label="Challans">
        {Object.entries(TABS).map(([value, label]) => (
          <Link key={value} href={`/app/consignments/challans?tab=${value}`} aria-current={value === tab ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {challans.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Challan</th>
              <th scope="col">With</th>
              <th scope="col">For</th>
              <th scope="col">Works</th>
              <th scope="col">{tab === "closed" ? "State" : "Due back"}</th>
            </tr>
          </thead>
          <tbody>
            {challans.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/app/consignments/challans/${c.id}`}>{c.number}</Link>
                  <span className="hint"> · {day(c.issued_on)}</span>
                </td>
                <td>{c.party_name}</td>
                <td>{purpose(c)}</td>
                <td>{tab === "closed" || c.awaited === c.works ? c.works : `${c.awaited} of ${c.works} left`}</td>
                <td>
                  {tab === "closed" ? STATUS[c.status] : c.due_back_on ? day(c.due_back_on) : "—"}
                  {c.overdue && <span className="error"> Overdue</span>}
                </td>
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
