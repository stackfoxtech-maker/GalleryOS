import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import type { ShowRow } from "../../shows/show";
import { startPost } from "../actions";
import { WorkSearch, type FoundWork } from "../work-search";

export const metadata: Metadata = { title: "New post · Gallery OS" };

/** S-MKT-07 first step: a post is about a work or a show. */
export default async function NewPostPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.may_draft_posts) redirect("/app");
  const { q = "" } = await searchParams;
  const tenant = { tenant: gallery.id };
  const { works } = await api<{ works: FoundWork[] }>(`/v1/artworks?${new URLSearchParams(q && { q: q.slice(0, 100) })}`, tenant);
  const shows = (await api<ShowRow[]>("/v1/exhibitions", tenant)).filter((s) => s.state !== "cancelled").slice(0, 10);
  return (
    <>
      <p className="hint">
        <Link href="/app/posts">Posts</Link>
      </p>
      <h1>What is the post about?</h1>
      <section className="card stack" aria-labelledby="work">
        <h2 id="work">A work</h2>
        <WorkSearch q={q} found={works.slice(0, 10)} label="Post" action={(id) => startPost.bind(null, "artwork_id", id)} />
      </section>
      {shows.length > 0 && (
        <section className="card stack" aria-labelledby="show">
          <h2 id="show">A show</h2>
          <ul className="plain-list">
            {shows.map((s) => (
              <li key={s.id}>
                <ActionForm action={startPost.bind(null, "show_id", s.id)} className="inline">
                  <span>{s.title}</span>{" "}
                  <button type="submit" className="button-quiet">
                    Post<span className="visually-hidden"> {s.title}</span>
                  </button>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
