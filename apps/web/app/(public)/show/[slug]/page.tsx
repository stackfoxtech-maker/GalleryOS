import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { jsonLd, paragraphs } from "../../../../lib/public";
import { MediaLink } from "../../../media-link";
import { directions } from "../../g/[slug]/gallery";
import { FollowButton } from "../../follow";
import { openingTime, showDates, showDay, status } from "../../show-card";
import { ReportLink } from "../../report-link";
import { WorkGrid } from "../../work-card";
import { loadShow } from "./show";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = await loadShow((await params).slug);
  if (!s) return { title: "Not found · Gallery OS", robots: { index: false } };
  const image = s.images[0]?.large;
  return {
    title: `${s.title} · ${s.gallery.name}`,
    description: s.statement?.slice(0, 200) ?? `${s.title} at ${s.gallery.name}, ${showDates(s)}`,
    openGraph: { title: `${s.title} at ${s.gallery.name}`, type: "website", images: image ? [{ url: image, alt: s.images[0]!.alt ?? s.title }] : [] },
  };
}

/**
 * S-PUB-09 show page. The API sends no works before the preview day, so none can leak into the page.
 * shortcut: no related events, RSVP or catalogue; they are R2.
 */
export default async function ShowPage({ params }: Props) {
  const s = await loadShow((await params).slug);
  if (!s) notFound();
  const [hero, ...views] = s.images;
  const where = [s.venue.address, s.venue.city].filter(Boolean).join("\n");
  return (
    <main id="main" className="public" tabIndex={-1}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "ExhibitionEvent",
          name: s.title,
          startDate: s.starts_on,
          endDate: s.ends_on,
          eventStatus: "https://schema.org/EventScheduled",
          eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
          location: { "@type": "Place", name: s.venue.name ?? s.gallery.name, address: { "@type": "PostalAddress", streetAddress: s.venue.address, ...(s.venue.city && { addressLocality: s.venue.city }) } },
          organizer: { "@type": "ArtGallery", name: s.gallery.name },
          ...(hero?.large && { image: hero.large }),
        })}
      />
      <header className="gallery-head">
        {hero?.large && (
          <figure className="view">
            <img src={hero.large} alt={hero.alt ?? ""} className="cover" />
            {hero.credit && <figcaption className="hint">Photo: {hero.credit}</figcaption>}
          </figure>
        )}
        <h1 className="serif">{s.title}</h1>
        <p>
          <Link href={`/g/${s.gallery.slug}`}>{s.gallery.name}</Link>
          {s.gallery.verified && <span className="hint"> · Verified gallery</span>}
        </p>
        <p>
          {showDates(s)} · <span className={s.state === "open" ? "open" : undefined}>{status(s)}</span>
        </p>
        {s.curator && <p>Curated by {s.curator}</p>}
        {s.state !== "past" && <FollowButton type="show" slug={s.slug} from={`/show/${s.slug}`} />}
      </header>
      <section aria-labelledby="visit" className="card stack">
        <h2 id="visit">Visit</h2>
        <p className="lines">{[s.venue.name, where].filter(Boolean).join("\n")}</p>
        {s.venue.status && <p className={s.venue.status.open ? "open" : undefined}>{s.venue.status.text}</p>}
        {s.opening_at && s.state !== "past" && <p>Opening: {openingTime({ ...s, opening_at: s.opening_at })}</p>}
        <p className="row-actions">
          <a href={directions(s.venue)} className="button button-quiet" rel="noreferrer">
            Directions
          </a>
          {s.state !== "past" && (
            <a href={`/show/${s.slug}/calendar.ics`} className="button button-quiet">
              Add to calendar
            </a>
          )}
        </p>
      </section>
      {s.statement && (
        <section aria-labelledby="statement" className="measure">
          <h2 id="statement">About the show</h2>
          {paragraphs(s.statement).map((p, i) => (
            <p key={i} className="lines">
              {p}
            </p>
          ))}
        </section>
      )}
      <section aria-labelledby="works">
        <h2 id="works">Works</h2>
        {s.works.length > 0 ? <WorkGrid works={s.works} ownPage /> : <p>{s.works_shown ? "The gallery has not listed the works of this show." : `The works appear here on ${showDay(s.works_from)}.`}</p>}
      </section>
      {views.length > 0 && (
        <section aria-labelledby="views">
          <h2 id="views">In the gallery</h2>
          <div className="views">
            {views.map((v, i) => (
              <figure key={i} className="view">
                {v.large && <img src={v.large} alt={v.alt ?? ""} width={v.width ?? undefined} height={v.height ?? undefined} loading="lazy" />}
                {v.credit && <figcaption className="hint">Photo: {v.credit}</figcaption>}
              </figure>
            ))}
          </div>
        </section>
      )}
      {s.links.length > 0 && (
        <section aria-labelledby="media" className="measure">
          <h2 id="media">Videos and links</h2>
          {s.links.map((l) => (
            <MediaLink key={l.id} link={l} />
          ))}
        </section>
      )}
      {s.credits && (
        <section aria-labelledby="credits" className="measure">
          <h2 id="credits">Credits</h2>
          <p className="lines">{s.credits}</p>
        </section>
      )}
      <p>
        <ReportLink type="show" target={s.slug} />
      </p>
    </main>
  );
}
