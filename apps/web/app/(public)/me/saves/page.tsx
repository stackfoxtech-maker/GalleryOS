import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asPerson } from "../../../../lib/visitor";
import { pageOf } from "../../../../lib/public";
import { ActionForm } from "../../../app/action-form";
import { address, count } from "../../browse";
import { PostCard, type Post } from "../../post-card";
import { ShareButton } from "../../share-button";
import { Pages, WorkGrid, type Work } from "../../work-card";
import { changeSave, createBoard, deleteBoard, forgetGone, renameBoard, shareBoard, unsave, unshareBoard } from "../actions";

export const metadata: Metadata = { title: "Saved · Gallery OS" };

interface Board {
  id: string;
  name: string;
  works: number;
  /** Its link, while it works. */
  shared: { token: string; until: string } | null;
}
type Saved = Work & { category: string; note: string | null; board_id: string | null; sold_since: boolean };

const HERE = "/me/saves";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * S-ACC-02. A board opens to others only through its link.
 * shortcut: comparing works to scale comes in R2.
 */
export default async function SavesPage({ searchParams }: { searchParams: Promise<{ board?: string; show?: string; page?: string }> }) {
  const query = await searchParams;
  const page = pageOf(query.page);
  const posts = query.show === "posts" ? await asPerson<{ posts: Post[]; more: boolean }>(`/me/saves/posts?page=${page}`, HERE) : null;
  const at = !posts && typeof query.board === "string" ? query.board : "";
  const mine = await asPerson<{ boards: Board[]; works: Saved[]; more: boolean; gone: number }>(`/me/saves?page=${posts ? 1 : page}${at && `&board=${encodeURIComponent(at)}`}`, HERE);
  if (!mine) notFound(); // a board that was deleted
  const board = mine.boards.find((b) => b.id === at);
  const tab = (href: string, on: boolean, name: string) => (
    <Link key={href} href={href} aria-current={on ? "page" : undefined}>
      {name}
    </Link>
  );
  return (
    <>
      <h1>{board ? board.name : "Saved"}</h1>
      <nav className="filters" aria-label="Boards">
        {tab(HERE, !at && !posts, "All works")}
        {mine.boards.map((b) => tab(`${HERE}?board=${b.id}`, b.id === at, `${b.name} (${b.works})`))}
        {mine.boards.length > 0 && tab(`${HERE}?board=none`, at === "none", "On no board")}
        {tab(`${HERE}?show=posts`, Boolean(posts), "Posts")}
      </nav>
      {mine.works.length > 0 && !posts && (
        <p>
          <Link href={at ? `/me/messages/new?board=${at}` : "/me/messages/new"}>Ask the galleries about these works</Link>
        </p>
      )}
      {!posts && (
        <div className="board-tools">
          {board && (
            <details className="card">
              <summary>{board.shared ? `Shared until ${day(board.shared.until)}` : "Share or change this board"}</summary>
              {board.shared ? (
                <>
                  <p>Whoever has the link sees the works on this board. Your notes and your name are not shown.</p>
                  <div className="row-actions">
                    <Link href={`/board/${board.shared.token}`} className="button button-quiet">
                      Open the shared page
                    </Link>
                    <ShareButton path={`/board/${board.shared.token}`} title={board.name} />
                    <ActionForm action={unshareBoard.bind(null, board.id)}>
                      <button className="button-quiet">Stop sharing</button>
                    </ActionForm>
                  </div>
                </>
              ) : (
                <ActionForm action={shareBoard.bind(null, board.id)}>
                  <div className="field">
                    <label htmlFor="days">The link works for</label>
                    <select id="days" name="days" defaultValue="30">
                      <option value="7">7 days</option>
                      <option value="30">30 days</option>
                      <option value="90">90 days</option>
                    </select>
                    <span className="hint">Whoever has the link sees the works. Your notes and your name are not shown.</span>
                  </div>
                  <button className="button-quiet">Create a link</button>
                </ActionForm>
              )}
              <ActionForm action={renameBoard.bind(null, board.id)}>
                <div className="field">
                  <label htmlFor="rename">Name</label>
                  <input id="rename" name="name" defaultValue={board.name} maxLength={80} required />
                </div>
                <button className="button-quiet">Rename</button>
              </ActionForm>
              <ActionForm action={deleteBoard.bind(null, board.id)}>
                <button className="button-quiet">Delete this board</button>
                <span className="hint"> Its works stay saved.</span>
              </ActionForm>
            </details>
          )}
          <details className="card">
            <summary>New board</summary>
            <ActionForm action={createBoard}>
              <div className="field">
                <label htmlFor="new-board">Name</label>
                <input id="new-board" name="name" maxLength={80} placeholder="Living room" required />
              </div>
              <button className="button-quiet">Create</button>
            </ActionForm>
          </details>
        </div>
      )}
      {posts ? (
        <>
          {posts.posts.length === 0 && (
            <p>
              No saved posts. Choose Save under a post in the <Link href="/feed">feed</Link>.
            </p>
          )}
          <div className="feed">
            {posts.posts.map((p) => (
              <PostCard key={p.id} post={p} from={HERE} />
            ))}
          </div>
          <Pages page={page} more={posts.more} href={`${HERE}?show=posts`} />
        </>
      ) : (
        <>
          {mine.works.length === 0 && (
            <p>
              {at ? "No works here yet. Choose the board under a saved work." : <>Nothing saved yet. Choose Save under a work in <Link href="/artworks">Artworks</Link>.</>}
            </p>
          )}
          <WorkGrid
            works={mine.works}
            below={(w) => (
              <>
                {w.sold_since && (
                  <p>
                    <strong>Sold since you saved it.</strong> <Link href={address("/artworks", { category: w.category, available: "1" })}>See similar works</Link>
                  </p>
                )}
                {w.note && <p className="lines">{w.note}</p>}
                <details>
                  <summary>
                    Move, note or remove<span className="visually-hidden">: {w.title}</span>
                  </summary>
                  <ActionForm action={changeSave.bind(null, w.slug)}>
                    <div className="field">
                      <label htmlFor={`board-${w.slug}`}>Board</label>
                      <select id={`board-${w.slug}`} name="board" defaultValue={w.board_id ?? ""}>
                        <option value="">No board</option>
                        {mine.boards.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor={`note-${w.slug}`}>Note, only for you</label>
                      <textarea id={`note-${w.slug}`} name="note" rows={3} maxLength={500} defaultValue={w.note ?? ""} />
                    </div>
                    <button className="button-quiet">Save</button>
                  </ActionForm>
                  <ActionForm action={unsave.bind(null, w.slug)}>
                    <button className="button-quiet">Remove from saved</button>
                  </ActionForm>
                </details>
              </>
            )}
          />
          <Pages page={page} more={mine.more} href={at ? `${HERE}?board=${at}` : HERE} />
          {mine.gone > 0 && !at && (
            <ActionForm action={forgetGone} className="row-actions">
              {count(mine.gone, "saved work is", "saved works are")} no longer on Gallery OS. <button className="button-quiet">Remove from saved</button>
            </ActionForm>
          )}
        </>
      )}
    </>
  );
}
