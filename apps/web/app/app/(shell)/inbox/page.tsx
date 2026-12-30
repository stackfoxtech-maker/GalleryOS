import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { STAGE_LABELS, when, type Enquiry } from "./enquiry";

export const metadata: Metadata = { title: "Inbox · Gallery OS" };

/**
 * S-CRM-03 enquiry inbox: new enquiries first, or all of them.
 * shortcut: queues "mine" and "waiting", assignment, SLA timers, saved replies and in-app replies come with
 * messaging and the advisor field; today the gallery replies by email or phone.
 */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ all?: string; before?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  const { all, before } = await searchParams;
  const query = new URLSearchParams(Object.entries({ stage: all ? undefined : "new", before }).filter((e): e is [string, string] => Boolean(e[1])));
  const { enquiries, next } = await api<{ enquiries: Enquiry[]; next: string | null }>(`/v1/enquiries?${query}`, { tenant: gallery.id });

  return (
    <>
      <h1>Inbox</h1>
      <nav aria-label="Queues" className="filters">
        <Link href="/app/inbox" aria-current={all ? undefined : "page"}>
          New
        </Link>
        <Link href="/app/inbox?all=1" aria-current={all ? "page" : undefined}>
          All enquiries
        </Link>
      </nav>
      {enquiries.length === 0 ? (
        <section className="card">
          <h2>{all ? "No enquiries yet" : "Nothing new"}</h2>
          <p>Enquiries from your public artwork pages arrive here.</p>
        </section>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">From</th>
              <th scope="col">Work</th>
              <th scope="col">Message</th>
              <th scope="col">Received</th>
              <th scope="col">Stage</th>
            </tr>
          </thead>
          <tbody>
            {enquiries.map((e) => (
              <tr key={e.id}>
                <td>
                  <Link href={`/app/inbox/${e.id}`}>{e.contact.name}</Link>
                </td>
                <td>{e.artwork?.title ?? "—"}</td>
                <td>{e.message.length > 80 ? `${e.message.slice(0, 80)}…` : e.message}</td>
                <td>{when(e.created_at)}</td>
                <td>
                  {STAGE_LABELS[e.stage]}
                  {e.first_reply_at && <span className="hint"> · Replied</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {next && (
        <p>
          <Link href={`/app/inbox?${new URLSearchParams({ ...(all && { all }), before: next })}`}>More enquiries</Link>
        </p>
      )}
    </>
  );
}
