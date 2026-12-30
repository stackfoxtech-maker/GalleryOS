import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ACCESS_COOKIE, sessionEmail } from "../../../lib/auth";
import { EnquiryForm } from "./enquiry-form";

interface PublicWork {
  slug: string;
  title: string;
  year_made: number | null;
  medium: string | null;
  about: string | null;
  height_mm: number | null;
  width_mm: number | null;
  depth_mm: number | null;
  edition_size: number;
  status: "available" | "on_hold" | "reserved" | "sold" | "on_loan" | "not_for_sale";
  ai_declaration: "none" | "assisted" | "generated";
  price: { minor: number; currency: string } | null;
  artist: { name: string; birth_year: number | null; bio: string | null };
  gallery: { name: string; slug: string };
  images: { width: number | null; height: number | null; alt: string | null; credit: string | null; thumb: string | null; large: string | null }[];
}

const AVAILABILITY: Record<PublicWork["status"], string> = {
  available: "Available",
  on_hold: "On hold",
  reserved: "Reserved",
  sold: "Sold",
  on_loan: "On loan",
  not_for_sale: "Not for sale",
};

/** null when the work is not listed: unpublished, never existed, or archived ("gone"). */
const load = cache(async (slug: string): Promise<PublicWork | "gone" | null> => {
  const res = await fetch(`${process.env.API_URL}/v1/public/artworks/${encodeURIComponent(slug)}`, { cache: "no-store" });
  if (res.status === 410) return "gone";
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`artwork ${slug}: API returned ${res.status}`);
  return res.json();
});

function size(w: PublicWork): string | null {
  const mm = [w.height_mm, w.width_mm, w.depth_mm].filter((n): n is number => n != null);
  if (!mm.length) return null;
  const cm = mm.map((n) => (n / 10).toLocaleString("en-IN", { maximumFractionDigits: 1 })).join(" × ");
  const inches = mm.map((n) => (n / 25.4).toLocaleString("en-IN", { maximumFractionDigits: 1 })).join(" × ");
  return `${cm} cm (${inches} in)`;
}

const price = (p: NonNullable<PublicWork["price"]>) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: p.currency, maximumFractionDigits: 0 }).format(p.minor / 100);

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const work = await load((await params).slug);
  if (!work || work === "gone") return { title: "Not found · Gallery OS", robots: { index: false } };
  const title = `${work.title} by ${work.artist.name}`;
  const image = work.images[0]?.large;
  return {
    title: `${title} · ${work.gallery.name}`,
    description: [work.medium, size(work), work.gallery.name].filter(Boolean).join(" · "),
    openGraph: { title, type: "website", images: image ? [{ url: image, alt: work.images[0]?.alt ?? title }] : [] },
  };
}

/**
 * S-PUB-03 artwork detail. The API sends no price unless the gallery shows it, so none can leak into the
 * page, its metadata or JSON-LD.
 * shortcut: WhatsApp, make offer, buy, deep zoom, video, links, share card, similar works and the waitlist come
 * later; an archived work shows a notice with status 200, not 410.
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
  const [main, ...more] = work.images;
  const dims = size(work);
  const alt = (i: PublicWork["images"][number]) => i.alt || `${work.title} by ${work.artist.name}`;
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
  };

  return (
    <main className="artwork">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <div className="artwork-media">
        {main?.large && (
          <figure>
            <img src={main.large} alt={alt(main)} width={main.width ?? undefined} height={main.height ?? undefined} />
            {main.credit && <figcaption className="hint">Photo: {main.credit}</figcaption>}
          </figure>
        )}
        {more.length > 0 && (
          <ul className="artwork-thumbs">
            {more.map((i, n) => (
              <li key={n}>
                <a href={i.large ?? undefined}>
                  <img src={i.thumb ?? undefined} alt={alt(i)} loading="lazy" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="artwork-info">
        <p className="hint">{work.gallery.name}</p>
        <h1 className="serif">{work.title}</h1>
        <p>
          <strong>{work.artist.name}</strong>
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
          {dims && (
            <>
              <dt>Size</dt>
              <dd>{dims}</dd>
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
        </dl>
        <p className="availability">
          {work.status === "available" ? (work.price ? price(work.price) : "Price on request") : AVAILABILITY[work.status]}
        </p>
        <section aria-labelledby="enquire">
          <h2 id="enquire">Ask about this work</h2>
          <EnquiryForm
            slug={work.slug}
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
        {work.artist.bio && (
          <section aria-labelledby="artist">
            <h2 id="artist">About {work.artist.name}</h2>
            <p>{work.artist.bio}</p>
          </section>
        )}
      </div>
    </main>
  );
}
