import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ENTRY_LABELS } from "../../../../lib/artists";
import type { PublicLink } from "../../../../lib/links";
import { jsonLd, pageOf, paragraphs, publicApi } from "../../../../lib/public";
import { MediaLink } from "../../../media-link";
import { FollowButton } from "../../follow";
import { showDates, type ShowItem } from "../../show-card";
import { Pages, WorkGrid, type Work } from "../../work-card";

interface Artist {
  slug: string;
  name: string;
  birth_year: number | null;
  death_year: number | null;
  city: string | null;
  website: string | null;
  instagram: string | null;
  portrait: { image: string | null; alt: string | null; credit: string | null } | null;
  entries: { kind: keyof typeof ENTRY_LABELS; year: number | null; title: string; place: string | null; url: string | null }[];
  links: PublicLink[];
  /** How many works can be bought now. */
  available: number;
  bio: { text: string; gallery: string } | null;
  galleries: { slug: string; name: string; city: string | null; works: number; represented: boolean }[];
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
 * shortcut: "tell me" is a message to a gallery; a waitlist for an artist with alerts of its own comes in R2, as does claiming the page.
 */
export default async function ArtistPage({ params, searchParams }: Props) {
  const page = pageOf((await searchParams).page);
  const artist = await load((await params).slug, page);
  if (!artist) notFound();
  const links = [
    ...(artist.website ? [{ label: "Website", url: artist.website }] : []),
    ...(artist.instagram ? [{ label: "Instagram", url: `https://www.instagram.com/${artist.instagram}/` }] : []),
  ];
  const born = artist.death_year ? (artist.birth_year ? `${artist.birth_year}–${artist.death_year}` : `Died ${artist.death_year}`) : artist.birth_year && `Born ${artist.birth_year}`;
  const groups = [
    { id: "represented", title: "Represented by", galleries: artist.galleries.filter((g) => g.represented) },
    { id: "galleries", title: "Shown by", galleries: artist.galleries.filter((g) => !g.represented) },
  ];
  return (
    <main id="main" className="public" tabIndex={-1}>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ "@context": "https://schema.org", "@type": "Person", name: artist.name, jobTitle: "Artist", ...(artist.birth_year && { birthDate: String(artist.birth_year) }), ...(artist.death_year && { deathDate: String(artist.death_year) }), ...(links.length && { sameAs: links.map((l) => l.url) }) })} />
      <h1 className="serif">{artist.name}</h1>
      <p className="hint">{[born, artist.city, "Page made from gallery listings, not claimed by the artist"].filter(Boolean).join(" · ")}</p>
      {artist.portrait?.image && (
        <figure className="portrait">
          <img src={artist.portrait.image} alt={artist.portrait.alt ?? `Portrait of ${artist.name}`} />
          {artist.portrait.credit && <figcaption className="hint">{artist.portrait.credit}</figcaption>}
        </figure>
      )}
      <FollowButton type="artist" slug={artist.slug} from={`/artist/${artist.slug}`} />
      {links.length > 0 && (
        <p className="row-actions">
          {links.map((l) => (
            <a key={l.label} href={l.url} rel="noreferrer nofollow">
              {l.label}
            </a>
          ))}
        </p>
      )}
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
      <section aria-labelledby="works" className="stack">
        <h2 id="works">Works</h2>
        {artist.available === 0 && (
          <div className="card stack">
            <p>
              <strong>No work by {artist.name} is available now.</strong> Follow to see new ones in your feed, or ask a gallery to tell you when there is one:
            </p>
            <ul className="plain-list">
              {artist.galleries.map((g) => (
                <li key={g.slug}>
                  <Link href={`/g/${g.slug}/visit?artist=${artist.slug}#message`}>Ask {g.name}</Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <WorkGrid works={artist.works} />
        <Pages page={page} more={artist.more} href={`/artist/${artist.slug}`} />
      </section>
      {artist.links.length > 0 && (
        <section aria-labelledby="media" className="measure">
          <h2 id="media">Videos and links</h2>
          {artist.links.map((l) => (
            <MediaLink key={l.id} link={l} />
          ))}
        </section>
      )}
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
      {artist.entries.length > 0 && (
        <section aria-labelledby="cv" className="measure">
          <h2 id="cv">CV and press</h2>
          {Object.entries(ENTRY_LABELS).map(([kind, label]) => {
            const entries = artist.entries.filter((e) => e.kind === kind);
            return (
              entries.length > 0 && (
                <div key={kind}>
                  <h3>{label}</h3>
                  <ul className="plain-list">
                    {entries.map((e, i) => (
                      <li key={i}>
                        {e.year && <span className="hint">{e.year} · </span>}
                        {e.url ? (
                          <a href={e.url} rel="noreferrer nofollow">
                            {e.title}
                          </a>
                        ) : (
                          e.title
                        )}
                        {e.place && `, ${e.place}`}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            );
          })}
        </section>
      )}
      {groups.map(
        (group) =>
          group.galleries.length > 0 && (
            <section key={group.id} aria-labelledby={group.id}>
              <h2 id={group.id}>{group.title}</h2>
              <ul className="plain-list">
                {group.galleries.map((g) => (
                  <li key={g.slug}>
                    <Link href={`/g/${g.slug}`}>{g.name}</Link>
                    <span className="hint">
                      {g.city && `, ${g.city}`} · {g.works === 1 ? "1 work" : `${g.works} works`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
    </main>
  );
}
