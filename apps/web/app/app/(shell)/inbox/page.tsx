import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { pageOf } from "../../../../lib/public";
import { Pages } from "../../../(public)/work-card";
import { STAGE_LABELS, waited, when, type Enquiry } from "./enquiry";

export const metadata: Metadata = { title: "Inbox · Gallery OS" };

interface Thread {
  id: string;
  name: string;
  advisor: string | null;
  last_at: string;
  waiting_since: string | null;
  last: string;
  from_gallery: boolean;
  enquiry_id: string;
}
const QUEUES = { waiting: "Waiting for an answer", mine: "Mine", all: "Conversations", spam: "Spam" };
const EMPTY = { waiting: "Nobody is waiting", mine: "None of these contacts are yours", all: "No conversations yet", spam: "No spam" };
type Queue = keyof typeof QUEUES;

/** S-CRM-03 enquiry inbox: new enquiries first; conversations by queue; or every enquiry. */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ all?: string; before?: string; queue?: string; page?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  const { all, before, queue: asked, page } = await searchParams;
  const queue = asked && Object.hasOwn(QUEUES, asked) ? (asked as Queue) : null;
  return (
    <>
      <h1>Inbox</h1>
      <nav aria-label="Queues" className="filters">
        <Link href="/app/inbox" aria-current={all || queue ? undefined : "page"}>
          New
        </Link>
        {Object.entries(QUEUES).map(([q, name]) => (
          <Link key={q} href={`/app/inbox?queue=${q}`} aria-current={q === queue ? "page" : undefined}>
            {name}
          </Link>
        ))}
        <Link href="/app/inbox?all=1" aria-current={all && !queue ? "page" : undefined}>
          All enquiries
        </Link>
        <Link href="/app/inbox/replies">Saved replies</Link>
      </nav>
      {queue ? <Threads queue={queue} page={pageOf(page)} tenant={gallery.id} /> : <Enquiries all={all} before={before} tenant={gallery.id} />}
    </>
  );
}

async function Threads({ queue, page, tenant }: { queue: Queue; page: number; tenant: string }) {
  const { threads, more } = await api<{ threads: Thread[]; more: boolean }>(`/v1/threads?queue=${queue}&page=${page}`, { tenant });
  if (!threads.length && page === 1)
    return (
      <section className="card">
        <h2>{EMPTY[queue]}</h2>
        <p>Conversations start with an enquiry from your public pages.</p>
      </section>
    );
  return (
    <>
      <table>
        <thead>
          <tr>
            <th scope="col">With</th>
            <th scope="col">Last message</th>
            <th scope="col">Waiting</th>
            <th scope="col">Looked after by</th>
          </tr>
        </thead>
        <tbody>
          {threads.map((t) => (
            <tr key={t.id}>
              <td>
                <Link href={`/app/inbox/${t.enquiry_id}`}>{t.name}</Link>
                <br />
                <span className="hint">{when(t.last_at)}</span>
              </td>
              <td>
                {t.from_gallery && <span className="hint">You: </span>}
                {t.last}
              </td>
              <td data-label="Waiting: ">{t.waiting_since ? <span className={Date.now() - Date.parse(t.waiting_since) > 86_400_000 ? "error" : undefined}>{waited(t.waiting_since)}</span> : "—"}</td>
              <td data-label="Looked after by: ">{t.advisor ?? "Nobody"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pages page={page} more={more} href={`/app/inbox?queue=${queue}`} />
    </>
  );
}

async function Enquiries({ all, before, tenant }: { all?: string; before?: string; tenant: string }) {
  const query = new URLSearchParams(Object.entries({ stage: all ? undefined : "new", before }).filter((e): e is [string, string] => Boolean(e[1])));
  const { enquiries, next } = await api<{ enquiries: Enquiry[]; next: string | null }>(`/v1/enquiries?${query}`, { tenant });
  return (
    <>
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
