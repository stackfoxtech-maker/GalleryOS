import type { Metadata } from "next";
import Link from "next/link";
import { publicApi } from "../../../lib/public";
import { address, count, kept, SUGGESTED, type Query, type Suggestion } from "../browse";
import { GalleryList, type GalleryItem } from "../gallery-card";
import { SearchBox } from "../search-box";
import { ShowList, type ShowItem } from "../show-card";
import { WorkGrid, type Work } from "../work-card";

interface Results {
  works: Work[];
  more_works: boolean;
  artists: { slug: string; name: string; works: number; galleries: string }[];
  galleries: GalleryItem[];
  shows: ShowItem[];
  posts: { id: string; gallery: string; text: string; at: string }[];
  /** When nothing matches: similar names, and words of the search that find works alone. */
  close: Suggestion[];
  broader: { q: string; n: number }[];
}

export const metadata: Metadata = { title: "Search · Gallery OS", robots: { index: false } };

/**
 * S-PUB-13 search results.
 * shortcut: saved searches and alerts are R2.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { q, type } = kept(await searchParams, ["q", "type"]);
  const found = q ? await publicApi<Results>(`/search?q=${encodeURIComponent(q)}`) : null;
  const show = (name: string) => !type || type === name;
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1>{q ? `Results for “${q}”` : "Search"}</h1>
      <SearchBox key={q} value={q} />
      {q && !found && <p className="error">Search for up to 100 letters.</p>}
      {found && (
        <>
          <nav aria-label="Kinds of result" className="tabs">
            <Link href={address("/search", { q: q! })} aria-current={type ? undefined : "page"}>
              All
            </Link>
            <Link href={address("/artworks", { q: q! })}>Works</Link>
            <Link href={address("/search", { q: q!, type: "artists" })} aria-current={type === "artists" ? "page" : undefined}>
              Artists
            </Link>
            <Link href={address("/search", { q: q!, type: "galleries" })} aria-current={type === "galleries" ? "page" : undefined}>
              Galleries
            </Link>
            <Link href={address("/search", { q: q!, type: "shows" })} aria-current={type === "shows" ? "page" : undefined}>
              Shows
            </Link>
            <Link href={address("/search", { q: q!, type: "posts" })} aria-current={type === "posts" ? "page" : undefined}>
              Posts
            </Link>
          </nav>
          {!type && found.works.length > 0 && (
            <section aria-labelledby="works">
              <h2 id="works">Works</h2>
              <WorkGrid works={found.works} />
              {found.more_works && <Link href={address("/artworks", { q: q! })}>See all works for “{q}”</Link>}
            </section>
          )}
          {show("artists") && found.artists.length > 0 && (
            <section aria-labelledby="artists">
              <h2 id="artists">Artists</h2>
              <ul className="plain-list">
                {found.artists.map((a) => (
                  <li key={a.slug}>
                    <Link href={`/artist/${a.slug}`} className="serif">
                      {a.name}
                    </Link>{" "}
                    <span className="hint">
                      {count(a.works, "work", "works")} at {a.galleries}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {show("galleries") && found.galleries.length > 0 && (
            <section aria-labelledby="galleries">
              <h2 id="galleries">Galleries</h2>
              <GalleryList galleries={found.galleries} />
            </section>
          )}
          {show("shows") && found.shows.length > 0 && (
            <section aria-labelledby="shows">
              <h2 id="shows">Shows</h2>
              <ShowList shows={found.shows} />
            </section>
          )}
          {show("posts") && found.posts.length > 0 && (
            <section aria-labelledby="posts">
              <h2 id="posts">Posts</h2>
              <ul className="plain-list">
                {found.posts.map((p) => (
                  <li key={p.id}>
                    <Link href={`/p/${p.id}`}>{p.text}</Link>{" "}
                    <span className="hint">
                      {p.gallery}, {new Date(p.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(type === "artists" || type === "galleries" || type === "shows" || type === "posts") && !found[type].length && <p>No {type} match this search.</p>}
          {!type && !found.works.length && !found.artists.length && !found.galleries.length && !found.shows.length && !found.posts.length && (
            <section aria-labelledby="nothing">
              <h2 id="nothing">Nothing matches exactly</h2>
              {found.close.length > 0 && (
                <>
                  <p>Did you mean:</p>
                  <ul className="plain-list">
                    {found.close.map((c) => (
                      <li key={c.kind + c.slug}>
                        <Link href={SUGGESTED[c.kind] + c.slug}>{c.name}</Link> <span className="hint">{c.kind}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {found.broader.length > 0 && (
                <>
                  <p>Or search for fewer words:</p>
                  <ul className="chips">
                    {found.broader.map((b) => (
                      <li key={b.q}>
                        <Link href={address("/search", { q: b.q })}>
                          {b.q} ({b.n})
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p>
                Check the spelling or use fewer words, or browse <Link href="/artworks">all artworks</Link> and <Link href="/galleries">all galleries</Link>.
              </p>
            </section>
          )}
        </>
      )}
    </main>
  );
}
