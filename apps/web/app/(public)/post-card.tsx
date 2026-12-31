import Link from "next/link";
import { LABELS, type Label } from "../../lib/moderation";
import { paragraphs } from "../../lib/public";
import { count } from "./browse";
import { block, follow, react } from "./follow-actions";
import { ReportLink } from "./report-link";
import { ShareButton } from "./share-button";
import { ShowList, type ShowItem } from "./show-card";
import { WorkGrid, type Work } from "./work-card";

export const POST_TYPES = { new_works: "New works", show_announcement: "Show", opening_tonight: "Opens today", installation_view: "In the gallery", sold: "Sold" } as const;

export interface Post {
  id: string;
  type: keyof typeof POST_TYPES;
  body: string | null;
  ai: "none" | "assisted" | "generated";
  published_at: string;
  edited: boolean;
  likes: number;
  comments: number;
  /** Put on by moderators. */
  label: Label | null;
  gallery: { slug: string; name: string; city: string | null; verified: boolean; logo: string | null };
  images: { large: string | null; alt: string | null; credit: string | null; width: number | null; height: number | null }[];
  works: Work[];
  works_total: number;
  show: ShowItem | null;
  /** null for a visitor. */
  me: { liked: boolean; saved: boolean; following: boolean } | null;
  reason?: { text: string } | null;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export const postTitle = (p: Post) => `${POST_TYPES[p.type]} · ${p.gallery.name}`;

/** One post. `from` is the page it is on; `whole` on the post's own page. */
export function PostCard({ post: p, from, whole = false }: { post: Post; from: string; whole?: boolean }) {
  const Heading = whole ? "h1" : "h2";
  return (
    <article className="card stack post" aria-labelledby={p.id}>
      <header>
        <Heading id={p.id} className="post-title">
          {p.gallery.logo && <img src={p.gallery.logo} alt="" className="logo" />}
          <span>
            <Link href={`/g/${p.gallery.slug}`}>{p.gallery.name}</Link>
            <span className="visually-hidden">: {POST_TYPES[p.type]}</span>
          </span>
        </Heading>
        <p className="hint">
          {[p.gallery.verified && "Verified", p.gallery.city, POST_TYPES[p.type]].filter(Boolean).join(" · ")} ·{" "}
          <Link href={`/p/${p.id}`}>
            <time dateTime={p.published_at}>{when(p.published_at)}</time>
          </Link>
          {p.edited && " · Edited"}
          {p.ai !== "none" && (p.ai === "generated" ? " · Made with AI" : " · Made with help from AI")}
          {p.label && !(p.label === "ai" && p.ai !== "none") && <strong> · {LABELS[p.label]}</strong>}
        </p>
      </header>
      {p.body &&
        paragraphs(p.body).map((t, i) => (
          <p key={i} className="lines">
            {t}
          </p>
        ))}
      {p.images.length > 0 && (
        <div className={whole ? "views" : "post-images"}>
          {p.images.map((m, i) => (
            <figure key={i} className="view">
              {m.large && <img src={m.large} alt={m.alt ?? ""} width={m.width ?? undefined} height={m.height ?? undefined} loading="lazy" />}
              {m.credit && <figcaption className="hint">Photo: {m.credit}</figcaption>}
            </figure>
          ))}
        </div>
      )}
      {p.show && <ShowList shows={[p.show]} ownPage />}
      {p.works.length > 0 && <WorkGrid works={p.works} ownPage rail={!whole} />}
      {p.works_total > p.works.length && (
        <p>
          <Link href={whole ? `/g/${p.gallery.slug}/works` : `/p/${p.id}`}>See all {count(p.works_total, "work", "works")}</Link>
        </p>
      )}
      <div className="row-actions">
        <form action={react.bind(null, p.id, "like", from, !p.me?.liked)}>
          <button className="button-quiet" aria-pressed={p.me?.liked ?? false}>
            {p.me?.liked ? "Liked" : "Like"}
            {p.likes > 0 && ` · ${p.likes.toLocaleString("en-IN")}`}
          </button>
        </form>
        <form action={react.bind(null, p.id, "save", from, !p.me?.saved)}>
          <button className="button-quiet" aria-pressed={p.me?.saved ?? false}>
            {p.me?.saved ? "Saved" : "Save"}
            <span className="visually-hidden"> this post</span>
          </button>
        </form>
        {!p.me?.following && (
          <form action={follow.bind(null, "gallery", p.gallery.slug, from, "follow")}>
            <button className="button-quiet">
              Follow<span className="visually-hidden"> {p.gallery.name}</span>
            </button>
          </form>
        )}
        {!whole && (
          <Link href={`/p/${p.id}#comments`} className="button button-quiet">
            Comments{p.comments > 0 && ` · ${p.comments.toLocaleString("en-IN")}`}
          </Link>
        )}
        <ShareButton path={`/p/${p.id}`} title={postTitle(p)} />
        {whole && <ReportLink type="post" target={p.id} />}
      </div>
      {!whole && (
        <details>
          <summary>{p.reason ? "Why am I seeing this?" : "Show less"}</summary>
          {p.reason && <p>{p.reason.text}.</p>}
          <div className="row-actions">
            <form action={react.bind(null, p.id, "hide", from, true)}>
              <button className="button-quiet">Hide this post</button>
            </form>
            {p.me?.following && (
              <form action={follow.bind(null, "gallery", p.gallery.slug, from, "mute")}>
                <button className="button-quiet">Mute {p.gallery.name}</button>
              </form>
            )}
            <form action={block.bind(null, p.gallery.slug, from, true)}>
              <button className="button-quiet">Never show {p.gallery.name}</button>
            </form>
            <ReportLink type="post" target={p.id} />
          </div>
        </details>
      )}
    </article>
  );
}
