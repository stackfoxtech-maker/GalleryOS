import type { Metadata } from "next";
import Link from "next/link";
import { DOCUMENTS } from "../../../lib/legal";
import { TOPICS } from "../../../lib/help";
import { Officer } from "../legal/officer";

export const metadata: Metadata = { title: "Help · Gallery OS", description: "Help for visitors, collectors and galleries, and how to send a complaint." };

/** Topics that hold every word, title matches first. */
function search(q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  return TOPICS.filter((t) => hit(`${t.title} ${t.text}`)).sort((a, b) => Number(hit(b.title)) - Number(hit(a.title)));
}

/** S-PUB-23. */
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q: asked } = await searchParams;
  const q = typeof asked === "string" ? asked.trim().slice(0, 100) : "";
  const found = q ? search(q) : TOPICS;
  return (
    <main id="main" className="public measure" tabIndex={-1}>
      <h1>Help</h1>
      <form role="search" className="search-box" aria-label="Help">
        <input type="search" name="q" defaultValue={q} aria-label="Search help" placeholder="Search help" maxLength={100} />
        <button className="button-quiet">Search</button>
      </form>
      {q && (
        <p role="status">
          {found.length === 0 ? `Nothing about "${q}". Send us a message below.` : `${found.length} about "${q}".`} <Link href="/help">Show all</Link>
        </p>
      )}
      {(["Visitors and collectors", "Galleries"] as const).map((group) => {
        const topics = found.filter((t) => t.group === group);
        return (
          topics.length > 0 && (
            <section key={group}>
              <h2>{group}</h2>
              <ul className="plain-list">
                {topics.map((t) => (
                  <li key={t.slug}>
                    <Link href={`/help/${t.slug}`}>{t.title}</Link>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
      <section aria-labelledby="complaint">
        <h2 id="complaint">Complaints and takedown requests</h2>
        <p>You do not need an account. You get a ticket number and a date by which we answer.</p>
        <p className="row-actions">
          <Link href="/help/complaint" className="button">
            Send a complaint
          </Link>
          <Link href="/help/ticket" className="button button-quiet">
            Follow a ticket
          </Link>
        </p>
        <Officer />
      </section>
      <section aria-labelledby="documents">
        <h2 id="documents">Terms and policies</h2>
        <ul className="plain-list">
          {DOCUMENTS.map((d) => (
            <li key={d.slug}>
              <Link href={`/legal/${d.slug}`}>{d.title}</Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
