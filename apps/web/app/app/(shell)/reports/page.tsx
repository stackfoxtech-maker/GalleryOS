import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { REPORT_READERS } from "./report";

export const metadata: Metadata = { title: "Reports · Gallery OS" };

/** S-RPT-01: the reports this person may open. */
export default async function ReportsPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.some((p) => REPORT_READERS.includes(p))) redirect("/app");
  const { reports } = await api<{ reports: { key: string; title: string; about: string }[] }>("/v1/reports", { tenant: gallery.id });
  return (
    <>
      <h1>Reports</h1>
      <ul className="media-grid">
        {reports.map((r) => (
          <li key={r.key} className="card">
            <h2>
              <Link href={`/app/reports/${r.key}`}>{r.title}</Link>
            </h2>
            <p>{r.about}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
