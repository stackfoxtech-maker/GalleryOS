import type { Metadata } from "next";
import Link from "next/link";
import { asPerson } from "../../../../lib/visitor";
import { block, follow } from "../../follow-actions";

interface Followed {
  type: "gallery" | "artist" | "show";
  slug: string;
  name: string;
  muted: boolean;
  blocked: boolean;
}

export const metadata: Metadata = { title: "Who you follow · Gallery OS", robots: { index: false } };
const PATH = { gallery: "/g/", artist: "/artist/", show: "/show/" };
const HEADINGS = { gallery: "Galleries", artist: "Artists", show: "Shows" };
const HERE = "/feed/following";

export default async function FollowingPage() {
  const all = (await asPerson<Followed[]>("/follows", HERE)) ?? [];
  const blocked = all.filter((f) => f.blocked);
  return (
    <main id="main" className="public feed" tabIndex={-1}>
      <p className="hint">
        <Link href="/feed">Feed</Link>
      </p>
      <h1>Who you follow</h1>
      {all.length === blocked.length && (
        <p>
          Nobody yet. Open a <Link href="/galleries">gallery</Link>, an artist or a <Link href="/shows">show</Link> and choose Follow.
        </p>
      )}
      {(["gallery", "artist", "show"] as const).map((type) => {
        const list = all.filter((f) => f.type === type && !f.blocked);
        return (
          list.length > 0 && (
            <section key={type} aria-labelledby={type}>
              <h2 id={type}>{HEADINGS[type]}</h2>
              <ul className="plain-list">
                {list.map((f) => (
                  <li key={f.slug} className="row-actions">
                    <Link href={PATH[type] + f.slug} className="grow">
                      {f.name}
                      {f.muted && <span className="hint"> (muted)</span>}
                    </Link>
                    <form action={follow.bind(null, type, f.slug, HERE, f.muted ? "follow" : "mute")}>
                      <button className="button-quiet">
                        {f.muted ? "Show again" : "Mute"}
                        <span className="visually-hidden"> {f.name}</span>
                      </button>
                    </form>
                    <form action={follow.bind(null, type, f.slug, HERE, "unfollow")}>
                      <button className="button-quiet">
                        Stop following<span className="visually-hidden"> {f.name}</span>
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
      {blocked.length > 0 && (
        <section aria-labelledby="blocked">
          <h2 id="blocked">Never shown to you</h2>
          <ul className="plain-list">
            {blocked.map((f) => (
              <li key={f.slug} className="row-actions">
                <Link href={`/g/${f.slug}`} className="grow">
                  {f.name}
                </Link>
                <form action={block.bind(null, f.slug, HERE, false)}>
                  <button className="button-quiet">
                    Allow again<span className="visually-hidden"> {f.name}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
