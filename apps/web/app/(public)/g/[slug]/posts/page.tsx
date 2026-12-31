import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageOf } from "../../../../../lib/public";
import { visitorApi } from "../../../../../lib/visitor";
import { PostCard, type Post } from "../../../post-card";
import { Pages } from "../../../work-card";

export const metadata: Metadata = { title: "Posts" };

export default async function GalleryPostsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> }) {
  const [{ slug }, { page: asked }] = await Promise.all([params, searchParams]);
  const page = pageOf(asked);
  const found = await visitorApi<{ posts: Post[]; more: boolean }>(`/galleries/${encodeURIComponent(slug)}/posts?page=${page}`);
  if (!found) notFound();
  const here = `/g/${slug}/posts`;
  return (
    <div className="feed">
      {found.posts.length ? found.posts.map((p) => <PostCard key={p.id} post={p} from={here} />) : <p className="hint">No posts yet.</p>}
      <Pages page={page} more={found.more} href={here} />
    </div>
  );
}
