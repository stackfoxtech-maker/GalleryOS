import Link from "next/link";
import type { ReactNode } from "react";
import { SaveButton } from "./save-button";

export type Availability = "available" | "on_hold" | "reserved" | "sold" | "on_loan" | "not_for_sale";

export interface Work {
  slug: string;
  title: string;
  year_made: number | null;
  medium: string | null;
  status: Availability;
  price: { minor: number; currency: string } | null;
  artist: { name: string; slug: string };
  gallery: { name: string; slug: string; city: string | null; verified: boolean };
  image: { thumb: string | null; alt: string | null };
}

export const AVAILABILITY: Record<Availability, string> = {
  available: "Available",
  on_hold: "On hold",
  reserved: "Reserved",
  sold: "Sold",
  on_loan: "On loan",
  not_for_sale: "Not for sale",
};

export const price = (p: { minor: number; currency: string }) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: p.currency, maximumFractionDigits: 0 }).format(p.minor / 100);

/** The API sends no price unless the gallery shows it. */
export const priceLine = (w: Pick<Work, "status" | "price">) => (w.status === "available" ? (w.price ? price(w.price) : "Price on request") : AVAILABILITY[w.status]);

/**
 * A list of works. Every work names its gallery (S-PUB-07), except on that gallery's own pages. A rail is one row that scrolls.
 * `below` replaces the Save button under each work.
 */
export function WorkGrid<W extends Work>({ works, ownPage = false, rail = false, size, below }: { works: W[]; ownPage?: boolean; rail?: boolean; size?: string; below?: (work: W) => ReactNode }) {
  return (
    <ul className={rail ? "works works-rail" : size ? `works works-${size}` : "works"}>
      {works.map((w) => (
        <li key={w.slug}>
          <Link href={`/artwork/${w.slug}`} className="work-image">
            {w.image.thumb ? <img src={w.image.thumb} alt={w.image.alt || `${w.title} by ${w.artist.name}`} loading="lazy" /> : <span className="visually-hidden">{w.title}</span>}
          </Link>
          <p>
            <Link href={`/artwork/${w.slug}`} className="serif">
              {w.title}
            </Link>
            {w.year_made && <span className="hint">, {w.year_made}</span>}
            <br />
            <Link href={`/artist/${w.artist.slug}`}>{w.artist.name}</Link>
            {!ownPage && (
              <>
                <br />
                <Link href={`/g/${w.gallery.slug}`} className="hint">
                  {[w.gallery.name, w.gallery.city].filter(Boolean).join(", ")}
                </Link>
              </>
            )}
            <br />
            <span>{priceLine(w)}</span>
          </p>
          {below ? below(w) : <SaveButton slug={w.slug} title={w.title} />}
        </li>
      ))}
    </ul>
  );
}

/** Plain links, so page 2 is reachable without a script. `href` is the address without its page number. */
export function Pages({ page, more, href }: { page: number; more: boolean; href: string }) {
  if (page === 1 && !more) return null;
  const at = (n: number) => (n === 1 ? href : `${href}${href.includes("?") ? "&" : "?"}page=${n}`);
  return (
    <nav aria-label="Pages" className="row-actions">
      {page > 1 && (
        <Link href={at(page - 1)} rel="prev">
          Previous page
        </Link>
      )}
      <span className="hint">Page {page}</span>
      {more && (
        <Link href={at(page + 1)} rel="next">
          Next page
        </Link>
      )}
    </nav>
  );
}
