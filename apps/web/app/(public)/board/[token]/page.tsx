import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { publicApi } from "../../../../lib/public";
import { WorkGrid, type Work } from "../../work-card";

const load = cache((token: string) => publicApi<{ name: string; until: string; works: Work[] }>(`/boards/${encodeURIComponent(token)}`));
type Props = { params: Promise<{ token: string }> };

/** Never indexed, and the address goes to no other site. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const board = await load((await params).token);
  return { title: `${board?.name ?? "Not found"} · Gallery OS`, robots: { index: false }, referrer: "same-origin" };
}

/** A board someone shared by link (S-ACC-02), until the link ends. */
export default async function SharedBoardPage({ params }: Props) {
  const board = await load((await params).token);
  if (!board) notFound();
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1>{board.name}</h1>
      <p className="hint">A board shared with you. The link works until {new Date(board.until).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}.</p>
      {board.works.length ? <WorkGrid works={board.works} /> : <p>There are no works on it now.</p>}
    </main>
  );
}
