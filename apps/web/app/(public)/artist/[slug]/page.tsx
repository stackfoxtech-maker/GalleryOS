import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { jsonLd, pageOf, paragraphs, publicApi } from "../../../../lib/public";
import { FollowButton } from "../../follow";
import { showDates, type ShowItem } from "../../show-card";
import { Pages, WorkGrid, type Work } from "../../work-card";

interface Artist {
  slug: string;
  name: string;
  birth_year: number | null;
  bio: { text: string; gallery: string } | null;
  galleries: { slug: string; name: string; city: string | null; works: number }[];
  shows: ShowItem[];
  works: Work[];
  more: boolean;
}

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> };
const load = cache((slug: string, page: number) => publicApi<Artist>(`/artists/${encodeURIComponent(slug)}?page=${page}`));

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const a = await load((await params).slug, pageOf((await searchParams).page));
  if (!a) return { title: "Not found · Gallery OS", robots: { index: false } };
  return { title: `${a.name} · Gallery OS`, description: a.bio?.text.slice(0, 200) ?? `Works by ${a.name}` };
}

/**
 * S-PUB-07 artist profile: one page across every gallery that shows them.
 * shortcut: no portrait, CV, press, videos or waitlist yet; artists claim and edit their page in R2.
 */
export default async function ArtistPage({ params, searchParams }: Props) {
  const page = pageOf((await searchParams).page);
  const artist = await load((await params).slug, page);
  if (!artist) notFound();
  return (
    <main id="main" className="public" tabIndex={-1}>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ "@context": "https://schema.org", "@type": "Person", name: artist.name, jobTitle: "Artist", ...(artist.birth_year && { birthDate: String(artist.birth_year) }) })} />
      <h1 className="serif">{artist.name}</h1>
      <p className="hint">{[artist.birth_year && `Born ${artist.birth_year}`, "Page made from gallery listings, not claimed by the artist"].filter(Boolean).join(" · ")}</p>
      <FollowButton type="artist" slug={artist.slug} from={`/artist/${artist.slug}`} />
      {artist.bio && (
        <section aria-labelledby="about" className="measure">
          <h2 id="about">About</h2>
          {paragraphs(artist.bio.text).map((p, i) => (
            <p key={i} className="lines">
              {p}
            </p>
          ))}
          <p className="hint">Text from {artist.bio.gallery}</p>
        </section>
      )}
      <section aria-labelledby="works">
        <h2 id="works">Works</h2>
        <WorkGrid works={artist.works} />
        <Pages page={page} more={artist.more} href={`/artist/${artist.slug}`} />
      </section>
      {artist.shows.length > 0 && (
        <section aria-labelledby="shows">
          <h2 id="shows">Exhibitions</h2>
          <ul className="plain-list">
            {artist.shows.map((s) => (
              <li key={s.slug}>
                <Link href={`/show/${s.slug}`}>{s.title}</Link>
                <span className="hint">
                  , {[s.gallery.name, s.city].filter(Boolean).join(", ")} · {showDates(s)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="galleries">
        <h2 id="galleries">Shown by</h2>
        <ul className="plain-list">
          {artist.galleries.map((g) => (
            <li key={g.slug}>
              <Link href={`/g/${g.slug}`}>{g.name}</Link>
              <span className="hint">
                {g.city && `, ${g.city}`} · {g.works === 1 ? "1 work" : `${g.works} works`}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
