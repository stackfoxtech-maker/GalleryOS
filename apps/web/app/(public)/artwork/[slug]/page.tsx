import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ACCESS_COOKIE, sessionEmail } from "../../../../lib/auth";
import { IMAGE_ROLES } from "../../../../lib/images";
import type { PublicLink } from "../../../../lib/links";
import { LABELS, type Label } from "../../../../lib/moderation";
import { jsonLd as script, publicApi, siteUrl, whatsapp } from "../../../../lib/public";
import { STYLES, SUBJECTS } from "../../../../lib/works";
import { MediaLink } from "../../../media-link";
import { ReportLink } from "../../report-link";
import { SaveButton } from "../../save-button";
import { ShareButton } from "../../share-button";
import { priceLine, WorkGrid, type Availability, type Work } from "../../work-card";
import { EnquiryForm } from "./enquiry-form";
import { Seen } from "./seen";
import { Viewer } from "./viewer";

interface PublicWork {
  slug: string;
  title: string;
  year_made: number | null;
  medium: string | null;
  style: string | null;
  subject: string | null;
  about: string | null;
  height_mm: number | null;
  width_mm: number | null;
  depth_mm: number | null;
  framed_height_mm: number | null;
  framed_width_mm: number | null;
  framed_depth_mm: number | null;
  provenance: string | null;
  exhibition_history: string | null;
  edition_size: number;
  status: Availability;
  ai_declaration: "none" | "assisted" | "generated";
  /** Put on by moderators. */
  label: Label | null;
  price: { minor: number; currency: string } | null;
  artist: { name: string; birth_year: number | null; bio: string | null; slug: string | null };
  /** No slug while the gallery has no public profile. */
  gallery: { name: string; slug: string | null; verified: boolean; whatsapp: string | null };
  /** The gallery's own number for it. */
  code: string;
  images: { width: number | null; height: number | null; role: string; alt: string | null; credit: string | null; thumb: string | null; large: string | null; zoom: string | null }[];
  links: PublicLink[];
}

/** null when the work is not listed: unpublished, never existed, or archived ("gone"). */
const load = cache(async (slug: string): Promise<PublicWork | "gone" | null> => {
  const res = await fetch(`${process.env.API_URL}/v1/public/artworks/${encodeURIComponent(slug)}`, { cache: "no-store" });
  if (res.status === 410) return "gone";
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`artwork ${slug}: API returned ${res.status}`);
  return res.json();
});

function size(...sides: (number | null)[]): string | null {
  const mm = sides.filter((n): n is number => n != null);
  if (!mm.length) return null;
  const cm = mm.map((n) => (n / 10).toLocaleString("en-IN", { maximumFractionDigits: 1 })).join(" × ");
  const inches = mm.map((n) => (n / 25.4).toLocaleString("en-IN", { maximumFractionDigits: 1 })).join(" × ");
  return `${cm} cm (${inches} in)`;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const work = await load((await params).slug);
  if (!work || work === "gone") return { title: "Not found · Gallery OS", robots: { index: false } };
  const title = `${work.title} by ${work.artist.name}`;
  const image = work.images[0]?.large;
  return {
    title: `${title} · ${work.gallery.name}`,
    description: [work.medium, size(work.height_mm, work.width_mm, work.depth_mm), work.gallery.name].filter(Boolean).join(" · "),
    openGraph: { title, type: "website", images: image ? [{ url: image, alt: work.images[0]?.alt ?? title }] : [] },
  };
}

/**
 * S-PUB-03 artwork detail. The API sends no price unless the gallery shows it, so none can leak into the
 * page, its metadata or JSON-LD.
 * An archived work answers 410 (proxy.ts). shortcut: make offer, buy, similar works and the passport come in R2.
 */
export default async function ArtworkPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ via?: string }>;
}) {
  const [{ slug }, { via }, jar] = await Promise.all([params, searchParams, cookies()]);
  const work = await load(slug);
  if (!work) notFound();
  if (work === "gone") {
    return (
      <main className="narrow">
        <h1>This work is no longer listed</h1>
        <p>The gallery has taken it down.</p>
      </main>
    );
  }
  const main = work.images[0];
  const others = work.artist.slug ? ((await publicApi<{ works: Work[] }>(`/artists/${work.artist.slug}`))?.works.filter((w) => w.slug !== work.slug).slice(0, 8) ?? []) : [];
  const address = `${siteUrl()}/artwork/${work.slug}`;
  const waits = ["on_hold", "reserved", "sold"].includes(work.status);
  const dims = size(work.height_mm, work.width_mm, work.depth_mm);
  const framed = size(work.framed_height_mm, work.framed_width_mm, work.framed_depth_mm);
  const alt = (i: PublicWork["images"][number]) => i.alt || `${work.title} by ${work.artist.name}${i.role === "view" ? "" : `: ${IMAGE_ROLES[i.role]?.toLowerCase()}`}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "VisualArtwork",
    name: work.title,
    creator: { "@type": "Person", name: work.artist.name },
    ...(work.year_made && { dateCreated: String(work.year_made) }),
    ...(work.medium && { artMedium: work.medium }),
    ...(work.height_mm && { height: { "@type": "QuantitativeValue", value: work.height_mm / 10, unitCode: "CMT" } }),
    ...(work.width_mm && { width: { "@type": "QuantitativeValue", value: work.width_mm / 10, unitCode: "CMT" } }),
    ...(main?.large && { image: main.large }),
    ...(work.edition_size > 1 && { artEdition: work.edition_size }),
    url: address,
    ...(work.price && { offers: { "@type": "Offer", price: work.price.minor / 100, priceCurrency: work.price.currency, availability: "https://schema.org/InStock", url: address } }),
  };

  return (
    <main id="main" className="artwork" tabIndex={-1}>
      <Seen slug={work.slug} />
      <script type="application/ld+json" dangerouslySetInnerHTML={script(jsonLd)} />
      <div className="artwork-media">
        <Viewer pictures={work.images.map((i) => ({ ...i, alt: alt(i) }))} />
      </div>
      <div className="artwork-info">
        <p className="hint">
          {work.gallery.slug ? <Link href={`/g/${work.gallery.slug}`}>{work.gallery.name}</Link> : work.gallery.name}
          {work.gallery.verified && " · Verified gallery"}
        </p>
        <h1 className="serif">{work.title}</h1>
        <p>
          <strong>{work.artist.slug ? <Link href={`/artist/${work.artist.slug}`}>{work.artist.name}</Link> : work.artist.name}</strong>
          {work.artist.birth_year && <span className="hint"> (b. {work.artist.birth_year})</span>}
        </p>
        <dl className="facts">
          {work.year_made && (
            <>
              <dt>Year</dt>
              <dd>{work.year_made}</dd>
            </>
          )}
          {work.medium && (
            <>
              <dt>Medium</dt>
              <dd>{work.medium}</dd>
            </>
          )}
          {work.style && (
            <>
              <dt>Style</dt>
              <dd>
                <Link href={`/artworks?style=${work.style}`}>{STYLES[work.style]}</Link>
              </dd>
            </>
          )}
          {work.subject && (
            <>
              <dt>Subject</dt>
              <dd>
                <Link href={`/artworks?subject=${work.subject}`}>{SUBJECTS[work.subject]}</Link>
              </dd>
            </>
          )}
          {dims && (
            <>
              <dt>Size</dt>
              <dd>{dims}</dd>
            </>
          )}
          {framed && (
            <>
              <dt>Framed</dt>
              <dd>{framed}</dd>
            </>
          )}
          {work.edition_size > 1 && (
            <>
              <dt>Edition</dt>
              <dd>Edition of {work.edition_size}</dd>
            </>
          )}
          {work.ai_declaration !== "none" && (
            <>
              <dt>AI</dt>
              <dd>{work.ai_declaration === "assisted" ? "Made with AI assistance" : "AI generated"}</dd>
            </>
          )}
          {work.label && !(work.label === "ai" && work.ai_declaration !== "none") && (
            <>
              <dt>Label</dt>
              <dd>{LABELS[work.label]}</dd>
            </>
          )}
        </dl>
        <p className="availability">
          {priceLine(work)}
        </p>
        <div className="row-actions">
          <SaveButton slug={work.slug} title={work.title} />
          <ShareButton path={`/artwork/${work.slug}`} title={`${work.title} by ${work.artist.name}`} />
          {work.gallery.whatsapp && (
            <a
              href={whatsapp(work.gallery.whatsapp, `Hello, I would like to know more about "${work.title}" by ${work.artist.name} (${work.code}).\n${address}`)}
              className="button button-quiet"
              rel="noreferrer"
            >
              Ask on WhatsApp
            </a>
          )}
        </div>
        <section aria-labelledby="enquire">
          <h2 id="enquire">{waits ? "Ask, or join the waitlist" : "Ask about this work"}</h2>
          <EnquiryForm
            about={{ artwork: work.slug }}
            waitlist={waits}
            gallery={work.gallery.name}
            via={typeof via === "string" ? via : undefined}
            signedInAs={sessionEmail(jar.get(ACCESS_COOKIE)?.value)}
          />
        </section>
        {work.about && (
          <section aria-labelledby="about">
            <h2 id="about">About the work</h2>
            {work.about.split(/\n{2,}/).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>
        )}
        {[["Provenance", work.provenance] as const, ["Exhibition history", work.exhibition_history] as const].map(
          ([name, text]) =>
            text && (
              <section key={name}>
                <h2>{name}</h2>
                <p className="lines">{text}</p>
              </section>
            ),
        )}
        {work.links.length > 0 && (
          <section aria-labelledby="media">
            <h2 id="media">Videos and links</h2>
            {work.links.map((l) => (
              <MediaLink key={l.id} link={l} />
            ))}
          </section>
        )}
        {work.artist.bio && (
          <section aria-labelledby="artist">
            <h2 id="artist">About {work.artist.name}</h2>
            <p>{work.artist.bio}</p>
          </section>
        )}
        <p>
          <ReportLink type="artwork" target={work.slug} />
        </p>
      </div>
      {others.length > 0 && (
        <section className="artwork-more" aria-labelledby="more">
          <h2 id="more">More by {work.artist.name}</h2>
          <WorkGrid works={others} rail />
        </section>
      )}
    </main>
  );
}
