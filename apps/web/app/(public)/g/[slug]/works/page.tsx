import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageOf, publicApi } from "../../../../../lib/public";
import { Pages, WorkGrid, type Work } from "../../../work-card";

export const metadata: Metadata = { title: "Works" };

export default async function GalleryWorksPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> }) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const page = pageOf(query.page);
  const list = await publicApi<{ works: Work[]; more: boolean }>(`/galleries/${encodeURIComponent(slug)}/works?page=${page}`);
  if (!list) notFound();
  return (
    <section aria-labelledby="works">
      <h2 id="works">Works</h2>
      {list.works.length ? <WorkGrid works={list.works} ownPage /> : <p className="hint">No works are listed yet.</p>}
      <Pages page={page} more={list.more} href={`/g/${slug}/works`} />
    </section>
  );
}
