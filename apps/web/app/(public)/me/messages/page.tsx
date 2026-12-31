import type { Metadata } from "next";
import Link from "next/link";
import { asPerson } from "../../../../lib/visitor";

export const metadata: Metadata = { title: "Messages · Gallery OS" };

interface Thread {
  id: string;
  gallery: string;
  blocked: boolean;
  last_at: string;
  last: string | null;
  from_gallery: boolean | null;
  unread: boolean;
}

/** S-ACC-04: one conversation for each gallery. */
export default async function MessagesPage() {
  const threads = (await asPerson<Thread[]>("/me/threads", "/me/messages")) ?? [];
  return (
    <>
      <h1>Messages</h1>
      <p>
        <Link href="/me/messages/new">Ask about several saved works at once</Link>
      </p>
      {threads.length === 0 ? (
        <p>
          No conversations yet. Open a work in <Link href="/artworks">Artworks</Link> and ask its gallery about it.
        </p>
      ) : (
        <ul className="plain-list measure">
          {threads.map((t) => (
            <li key={t.id}>
              <Link href={`/me/messages/${t.id}`}>{t.unread ? <strong>{t.gallery}</strong> : t.gallery}</Link>
              <span className="hint">
                {" "}
                · {new Date(t.last_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                {t.unread && <strong> · New</strong>}
                {t.blocked && " · Blocked"}
              </span>
              <p className="hint clamp">
                {t.from_gallery === false && "You: "}
                {t.last ?? "Taken down"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
