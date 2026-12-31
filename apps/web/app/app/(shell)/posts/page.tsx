import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { POST_TYPES } from "../../../(public)/post-card";
import { api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { setAutomatic } from "./actions";

export const metadata: Metadata = { title: "Posts · Gallery OS" };

interface Row {
  id: string;
  type: keyof typeof POST_TYPES;
  body: string | null;
  system: boolean;
  publish_at: string | null;
  likes: number;
  impressions: number;
  author: string | null;
  show: string | null;
  works: string[];
}
const TABS = { live: "Published", draft: "Drafts", held: "Held for review", removed: "Removed" } as const;

/** S-MKT-07: the gallery's posts, the ones made by Gallery OS too. */
export default async function PostsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.may_draft_posts) redirect("/app");
  const asked = (await searchParams).status;
  const status = asked && asked in TABS ? (asked as keyof typeof TABS) : "live";
  const [posts, automatic] = await Promise.all([api<Row[]>(`/v1/posts?status=${status}`, { tenant: gallery.id }), api<{ on: boolean }>("/v1/posts/automatic", { tenant: gallery.id })]);
  return (
    <>
      <div className="page-head">
        <h1>Posts</h1>
        <Link href="/app/posts/new" className="button">
          New post
        </Link>
      </div>
      <nav className="filters" aria-label="Posts">
        {Object.entries(TABS).map(([value, label]) => (
          <Link key={value} href={`/app/posts?status=${value}`} aria-current={value === status ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {status === "live" && posts.length > 0 && <p className="hint">Seen counts signed-in people who let us remember what they have seen.</p>}
      {posts.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Post</th>
              <th scope="col">About</th>
              <th scope="col">By</th>
              {status === "live" && <th scope="col">Seen and liked</th>}
              <th scope="col">Date</th>
            </tr>
          </thead>
          <tbody>
            {posts.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/app/posts/${p.id}`}>{p.body?.split("\n")[0]!.slice(0, 80) || POST_TYPES[p.type]}</Link>
                  <br />
                  <span className="hint">{POST_TYPES[p.type]}</span>
                </td>
                <td>{[p.show, ...p.works].filter(Boolean).join(", ")}</td>
                <td>{p.system ? "Gallery OS" : (p.author ?? "Someone who left")}</td>
                {status === "live" && (
                  <td>
                    {p.impressions} seen, {p.likes} liked
                  </td>
                )}
                <td>{p.publish_at ? new Date(p.publish_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "Not published"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <section className="card">
          <h2>Nothing here</h2>
          <p>{status === "live" ? "Publishing a work or a show makes a post by itself. Write your own to say more." : "No posts in this list."}</p>
        </section>
      )}
      <section className="card stack" aria-labelledby="automatic">
        <h2 id="automatic">Automatic posts: {automatic.on ? "on" : "off"}</h2>
        <p>
          {automatic.on
            ? "When you publish a work or a show, and on the day of an opening, Gallery OS posts it for you. All new works of a day share one post."
            : "Publishing a work or a show makes no post. You can still write your own."}
        </p>
        {gallery.permissions.includes("marketing.post.publish") && (
          <ActionForm action={setAutomatic.bind(null, !automatic.on)}>
            <button type="submit" className="button-quiet">
              {automatic.on ? "Switch off" : "Switch on"}
            </button>
          </ActionForm>
        )}
      </section>
    </>
  );
}
