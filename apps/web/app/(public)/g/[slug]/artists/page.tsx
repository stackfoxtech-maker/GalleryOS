import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicApi } from "../../../../../lib/public";

export const metadata: Metadata = { title: "Artists" };

export default async function GalleryArtistsPage({ params }: { params: Promise<{ slug: string }> }) {
  const artists = await publicApi<{ slug: string; name: string; birth_year: number | null; works: number }[]>(`/galleries/${encodeURIComponent((await params).slug)}/artists`);
  if (!artists) notFound();
  return (
    <section aria-labelledby="artists">
      <h2 id="artists">Artists</h2>
      {artists.length ? (
        <ul className="plain-list">
          {artists.map((a) => (
            <li key={a.slug}>
              <Link href={`/artist/${a.slug}`}>{a.name}</Link>
              <span className="hint">
                {a.birth_year && ` (b. ${a.birth_year})`} · {a.works === 1 ? "1 work" : `${a.works} works`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">No artists are listed yet.</p>
      )}
    </section>
  );
}
