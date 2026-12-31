import Link from "next/link";
import type { ReactNode } from "react";
import { visitorApi } from "../../../../lib/visitor";
import { ActionForm } from "../../../app/action-form";
import { follow } from "../../follow-actions";
import { comment, deleteComment } from "../../moderation-actions";
import { ReportLink } from "../../report-link";

interface Comment {
  id: string;
  author: string | null;
  body: string | null;
  at: string;
  gone: boolean;
  held: boolean;
  from_gallery: boolean;
  mine: boolean | null;
  replies?: Comment[];
}
interface Thread {
  comments: Comment[];
  more: boolean;
  mentions: Record<string, string>;
  may: "yes" | "sign_in" | "followers" | "off";
  name: string | null;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** "@gallery-address" becomes a link when there is such a gallery. */
function linked(body: string, mentions: Record<string, string>): ReactNode[] {
  return body.split(/(@[a-z0-9-]+)/g).map((part, i) => {
    const name = part.startsWith("@") && Object.hasOwn(mentions, part.slice(1)) ? mentions[part.slice(1)] : null;
    return name ? (
      <Link key={i} href={`/g/${part.slice(1)}`}>
        @{name}
      </Link>
    ) : (
      part
    );
  });
}

function CommentForm({ post, parent, name, label }: { post: string; parent: string | null; name: string; label: string }) {
  const id = parent ?? "new";
  return (
    <ActionForm action={comment.bind(null, post, parent)}>
      <div className="field">
        <label htmlFor={`body-${id}`}>{label}</label>
        <textarea id={`body-${id}`} name="body" rows={parent ? 2 : 3} maxLength={1000} required />
      </div>
      <div className="field">
        <label htmlFor={`name-${id}`}>Name everyone will see</label>
        <input id={`name-${id}`} name="name" defaultValue={name} maxLength={60} required autoComplete="nickname" />
      </div>
      <button type="submit">{parent ? "Reply" : "Comment"}</button>
    </ActionForm>
  );
}

/** S-PUB-15: two levels, newest conversation first. */
export async function Comments({ post, gallery, page }: { post: string; gallery: { slug: string; name: string }; page: number }) {
  const t = await visitorApi<Thread>(`/posts/${post}/comments?page=${page}`);
  if (!t) return null;
  if (t.may === "off" && t.comments.length === 0) return <p className="hint">Comments are off for this post.</p>;
  const one = (c: Comment) => (
    <>
      {c.gone ? (
        <p className="hint">This comment is gone.</p>
      ) : (
        <>
          <p className="comment-head">
            <strong>{c.author}</strong>
            {c.from_gallery && <span> · {gallery.name}</span>} <span className="hint">· {when(c.at)}</span>
          </p>
          <p className="lines">{linked(c.body!, t.mentions)}</p>
          {c.held && <p className="hint">Only you see this until we have looked at it.</p>}
        </>
      )}
      <div className="row-actions">
        {!c.gone && !c.held && t.may === "yes" && (
          <details>
            <summary>
              Reply<span className="visually-hidden"> to {c.author}</span>
            </summary>
            <CommentForm post={post} parent={c.id} name={t.name ?? ""} label="Your reply" />
          </details>
        )}
        {c.mine && !c.gone && (
          <ActionForm action={deleteComment.bind(null, post, c.id)} className="inline">
            <button type="submit" className="button-quiet">
              Delete<span className="visually-hidden"> your comment</span>
            </button>
          </ActionForm>
        )}
        {!c.mine && !c.gone && <ReportLink type="comment" target={c.id} />}
      </div>
    </>
  );
  return (
    <section aria-labelledby="comments">
      <h2 id="comments">Comments</h2>
      {t.may === "yes" && <CommentForm post={post} parent={null} name={t.name ?? ""} label="Your comment" />}
      {t.may === "sign_in" && (
        <p>
          <Link href={`/auth?next=/p/${post}`}>Sign in</Link> to comment.
        </p>
      )}
      {t.may === "followers" && (
        <form action={follow.bind(null, "gallery", gallery.slug, `/p/${post}`, "follow")}>
          <p>Only people who follow {gallery.name} can comment here.</p>
          <button className="button-quiet">Follow</button>
        </form>
      )}
      {t.may === "off" && <p className="hint">New comments are off for this post.</p>}
      {t.comments.length === 0 && t.may !== "off" && <p className="hint">No comments yet.</p>}
      <ul className="comments">
        {t.comments.map((c) => (
          <li key={c.id} id={`c-${c.id}`}>
            {one(c)}
            {c.replies!.length > 0 && (
              <ul className="comments">
                {c.replies!.map((r) => (
                  <li key={r.id} id={`c-${r.id}`}>
                    {one(r)}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {(page > 1 || t.more) && (
        <nav className="row-actions" aria-label="Pages of comments">
          {page > 1 && <Link href={`/p/${post}?page=${page - 1}#comments`}>Newer</Link>}
          {t.more && <Link href={`/p/${post}?page=${page + 1}#comments`}>Older</Link>}
        </nav>
      )}
    </section>
  );
}
