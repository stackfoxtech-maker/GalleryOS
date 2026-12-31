import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { POST_TYPES } from "../../../../(public)/post-card";
import { LABELS, type Label } from "../../../../../lib/moderation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { Images, type Image } from "../../inventory/[id]/images";
import { limitComments, publishPost, removePost, savePost, tagWork } from "../actions";
import { WorkSearch, type FoundWork } from "../work-search";

export const metadata: Metadata = { title: "Post · Gallery OS" };

interface Draft {
  id: string;
  type: keyof typeof POST_TYPES;
  body: string | null;
  show_id: string | null;
  ai_declaration: "none" | "assisted" | "generated";
  status: "draft" | "live" | "held" | "removed";
  system: boolean;
  edited_at: string | null;
  version: number;
  comments_from: "everyone" | "followers" | "off";
  limit: { effect: "removed" | "restricted" | null; label: Label | null; case_id: string } | null;
  works: (FoundWork & { listed: boolean })[];
  images: Image[];
  shows: { id: string; title: string }[];
  gallery_public: boolean;
  may_publish: boolean;
}
const STATUS = { draft: "Draft", live: "Published", held: "Held for review: only your team sees it", removed: "Removed" };

/**
 * S-MKT-07 post composer.
 * shortcut: the preview is the post's own page after publishing; captions start from the record, without AI help yet.
 */
export default async function PostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string }> }) {
  const [{ id }, { q = "" }] = await Promise.all([params, searchParams]);
  const { gallery } = await getContext();
  if (!gallery?.may_draft_posts) redirect("/app");
  const tenant = { tenant: gallery.id };
  let post: Draft;
  try {
    post = await api(`/v1/posts/${encodeURIComponent(id)}`, tenant);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const edit = post.status !== "removed" && !post.system && (post.status === "draft" || post.may_publish);
  const found = edit && q ? (await api<{ works: FoundWork[] }>(`/v1/artworks?${new URLSearchParams({ q: q.slice(0, 100) })}`, tenant)).works.slice(0, 10) : [];
  return (
    <>
      <p className="hint">
        <Link href="/app/posts">Posts</Link>
      </p>
      <h1>{POST_TYPES[post.type]}</h1>
      <p className="hint">
        {STATUS[post.status]}
        {post.edited_at && " · Edited after publishing"}
        {post.system && " · Made by Gallery OS"}
        {post.status === "live" && (
          <>
            {" "}
            · <Link href={`/p/${post.id}`}>See the post</Link>
          </>
        )}
      </p>
      {post.limit && (
        <p className="banner banner-warn">
          Gallery OS {post.limit.effect === "removed" ? "took this post down" : post.limit.effect === "restricted" ? "left this post out of feeds and lists" : `put the label "${LABELS[post.limit.label!]}" on this post`}.{" "}
          <Link href={`/appeal/${post.limit.case_id}`}>See why, or appeal</Link>
        </p>
      )}
      {!post.gallery_public && (
        <p className="banner banner-warn">
          Visitors see your posts once your gallery&apos;s <Link href="/app/profile">public profile</Link> is published.
        </p>
      )}

      {edit ? (
        <section className="card stack" aria-labelledby="text">
          <h2 id="text">Text</h2>
          {post.status === "live" && <p>Visitors will see that the post was edited.</p>}
          <ActionForm action={savePost.bind(null, post.id)}>
            <input type="hidden" name="version" value={post.version} />
            <div className="field">
              <label htmlFor="body">Caption</label>
              <textarea id="body" name="body" rows={5} defaultValue={post.body ?? ""} maxLength={2200} />
            </div>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="type">Kind of post</label>
                <select id="type" name="type" defaultValue={post.type}>
                  {(["new_works", "installation_view", "show_announcement", "sold"] as const).map((t) => (
                    <option key={t} value={t}>
                      {POST_TYPES[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="show_id">Show</label>
                <select id="show_id" name="show_id" defaultValue={post.show_id ?? ""}>
                  <option value="">None</option>
                  {post.shows.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="ai_declaration">Pictures or text made with AI</label>
                <select id="ai_declaration" name="ai_declaration" defaultValue={post.ai_declaration}>
                  <option value="none">No</option>
                  <option value="assisted">With help from AI</option>
                  <option value="generated">Made by AI</option>
                </select>
              </div>
            </div>
            <button type="submit">{post.status === "draft" ? "Save draft" : "Save changes"}</button>
          </ActionForm>
        </section>
      ) : (
        post.body && <p className="lines">{post.body}</p>
      )}

      <section className="card stack" aria-labelledby="works">
        <h2 id="works">Works in the post</h2>
        {post.works.length === 0 && <p className="hint">None.</p>}
        <ul className="plain-list">
          {post.works.map((w) => (
            <li key={w.id}>
              <Link href={`/app/inventory/${w.id}`}>{w.title}</Link> <span className="hint">{`${w.artist} · ${w.inventory_no}`}</span>
              {!w.listed && <span> · Not published, so visitors will not see it</span>}
              {edit && (
                <ActionForm action={tagWork.bind(null, post.id, w.id, false)} className="inline">
                  <button type="submit" className="button-quiet">
                    Remove<span className="visually-hidden"> {w.title}</span>
                  </button>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
        {edit && (
          <>
            <h3>Add a work</h3>
            <WorkSearch q={q} found={found} label="Add" action={(w) => tagWork.bind(null, post.id, w, true)} />
          </>
        )}
      </section>

      {!post.system && <Images kind="posts" id={post.id} images={post.images} edit={edit} />}

      {post.status !== "removed" && post.may_publish && (
        <section className="card stack" aria-labelledby="comments">
          <h2 id="comments">Comments</h2>
          <ActionForm action={limitComments.bind(null, post.id)}>
            <div className="field">
              <label htmlFor="from">Who can comment</label>
              <select id="from" name="from" defaultValue={post.comments_from}>
                <option value="everyone">Everyone</option>
                <option value="followers">People who follow your gallery</option>
                <option value="off">Nobody</option>
              </select>
            </div>
            <button type="submit" className="button-quiet">
              Save
            </button>
          </ActionForm>
        </section>
      )}
      {post.status === "draft" && (
        <section className="card stack" aria-labelledby="publish">
          <h2 id="publish">Publish</h2>
          {post.may_publish ? (
            <ActionForm action={publishPost.bind(null, post.id)}>
              <button type="submit">Publish</button>
            </ActionForm>
          ) : (
            <p>Someone who publishes posts finds this draft under Posts, Drafts.</p>
          )}
        </section>
      )}
      {post.status !== "removed" && (post.status === "draft" || post.may_publish) && (
        <section className="card stack" aria-labelledby="remove">
          <h2 id="remove">Remove</h2>
          <p>{post.status === "draft" ? "The draft is put away." : "The post leaves the feed and its page is gone at once."} This cannot be undone.</p>
          <ActionForm action={removePost.bind(null, post.id)}>
            <button type="submit" className="button-quiet">
              Remove this post
            </button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
