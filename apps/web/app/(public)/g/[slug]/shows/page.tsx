import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicApi } from "../../../../../lib/public";
import { ShowList, type ShowItem } from "../../../show-card";

export const metadata: Metadata = { title: "Shows" };

export default async function GalleryShowsPage({ params }: { params: Promise<{ slug: string }> }) {
  const shows = await publicApi<ShowItem[]>(`/galleries/${encodeURIComponent((await params).slug)}/shows`);
  if (!shows) notFound();
  const current = shows.filter((s) => s.state !== "past");
  const past = shows.filter((s) => s.state === "past");
  return (
    <>
      <section aria-labelledby="shows">
        <h2 id="shows">On now and coming</h2>
        {current.length ? <ShowList shows={current} ownPage /> : <p className="hint">No show is open or announced at the moment.</p>}
      </section>
      {past.length > 0 && (
        <section aria-labelledby="past">
          <h2 id="past">Past shows</h2>
          <ShowList shows={past} ownPage />
        </section>
      )}
    </>
  );
}
