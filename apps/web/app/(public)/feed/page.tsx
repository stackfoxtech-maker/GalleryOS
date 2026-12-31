import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { visitorApi, visitorToken } from "../../../lib/visitor";
import { address, kept, without, type Query } from "../browse";
import { GalleryList, type GalleryItem } from "../gallery-card";
import { PostCard, type Post } from "../post-card";

interface Feed {
  posts: Post[];
  next: string | null;
  suggested: GalleryItem[];
}

export const metadata: Metadata = { title: "Feed · Gallery OS", description: "New works, shows and openings from galleries." };
const TABS = { foryou: "For you", following: "Following", nearby: "Nearby" } as const;

/**
 * S-PUB-14 social feed.
 * shortcut: nearby is one city until places have coordinates; no sliders for the mix yet, and comments and reports come
 * with moderation.
 */
export default async function FeedPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const applied = kept(query, ["tab", "city", "no_ai", "cursor"]);
  const tab = applied.tab ?? "foryou";
  const [feed, token] = await Promise.all([visitorApi<Feed>(address("/feed", applied)), visitorToken()]);
  if (!feed) notFound();
  const here = without(applied, "cursor");
  const at = (t: string) => address("/feed", t === "foryou" ? without(here, "tab") : { ...here, tab: t });
  return (
    <main id="main" className="public feed" tabIndex={-1}>
      <div className="page-head">
        <h1>Feed</h1>
        {token && <Link href="/feed/following">Who you follow</Link>}
      </div>
      <nav aria-label="Feed" className="tabs">
        {Object.entries(TABS).map(([value, label]) => (
          <Link key={value} href={at(value)} aria-current={tab === value ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <form action="/feed" className="row-actions city-picker" key={address("", here)}>
        {tab !== "foryou" && <input type="hidden" name="tab" value={tab} />}
        {tab !== "following" && (
          <div>
            <label htmlFor="city">Your city</label>
            <input id="city" name="city" defaultValue={applied.city} maxLength={80} />
          </div>
        )}
        <label className="check">
          <input type="checkbox" name="no_ai" value="1" defaultChecked={applied.no_ai === "1"} /> Hide work made with AI
        </label>
        <button className="button-quiet">Show</button>
      </form>
      {feed.posts.map((p) => (
        <PostCard key={p.id} post={p} from="/feed" />
      ))}
      {feed.next ? (
        <Link href={address("/feed", { ...here, cursor: feed.next })} rel="next" className="button button-quiet">
          Older posts
        </Link>
      ) : (
        <End tab={tab} city={applied.city} signedIn={Boolean(token)} empty={!feed.posts.length} />
      )}
      {feed.suggested.length > 0 && (
        <section aria-labelledby="suggested">
          <h2 id="suggested">Galleries to follow</h2>
          <GalleryList galleries={feed.suggested} />
        </section>
      )}
    </main>
  );
}

function End({ tab, city, signedIn, empty }: { tab: string; city?: string; signedIn: boolean; empty: boolean }) {
  if (tab === "following" && !signedIn) {
    return (
      <p>
        <Link href="/auth?next=/feed">Sign in</Link> to see posts from the galleries, artists and shows you follow.
      </p>
    );
  }
  return (
    <p>
      {!empty ? "That is everything for now." : tab === "following" ? "Nothing yet from the galleries, artists and shows you follow." : tab === "nearby" ? (city ? `No posts from ${city} yet.` : "Enter your city to see posts from galleries there.") : "No posts yet."}{" "}
      Explore <Link href="/artworks">artworks</Link>, <Link href="/shows">shows</Link> and <Link href="/galleries">galleries</Link>.
    </p>
  );
}
