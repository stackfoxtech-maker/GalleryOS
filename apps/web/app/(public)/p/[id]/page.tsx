import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { pageOf } from "../../../../lib/public";
import { visitorApi } from "../../../../lib/visitor";
import { PostCard, postTitle, type Post } from "../../post-card";
import { Comments } from "./comments";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> };
const load = cache((id: string) => visitorApi<Post>(`/posts/${encodeURIComponent(id)}`));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await load((await params).id);
  if (!p) return { title: "Not found · Gallery OS", robots: { index: false } };
  const image = p.images[0]?.large ?? p.show?.image.thumb ?? p.works[0]?.image.thumb;
  return {
    title: postTitle(p),
    description: p.body?.slice(0, 200) ?? postTitle(p),
    openGraph: { title: postTitle(p), type: "article", publishedTime: p.published_at, images: image ? [{ url: image, alt: p.images[0]?.alt ?? postTitle(p) }] : [] },
  };
}

/** S-PUB-15 post page. A draft or a removed post is a 404. */
export default async function PostPage({ params, searchParams }: Props) {
  const post = await load((await params).id);
  if (!post) notFound();
  return (
    <main id="main" className="public feed" tabIndex={-1}>
      <PostCard post={post} from={`/p/${post.id}`} whole />
      <Comments post={post.id} gallery={post.gallery} page={pageOf((await searchParams).page)} />
    </main>
  );
}
