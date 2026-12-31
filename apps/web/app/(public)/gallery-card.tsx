import Link from "next/link";
import { count } from "./browse";

export interface GalleryItem {
  slug: string;
  name: string;
  city: string | null;
  claimed: boolean;
  verified: boolean;
  specialisms: string[];
  works: number;
  image: string | null;
  status: { open: boolean; text: string } | null;
}

/** Galleries in a list. Unclaimed ones always say so (§9.3). */
export function GalleryList({ galleries }: { galleries: GalleryItem[] }) {
  return (
    <ul className="gallery-list">
      {galleries.map((g) => (
        <li key={g.slug} className="card">
          {g.image && <img src={g.image} alt="" loading="lazy" className="logo" />}
          <div>
            <Link href={`/g/${g.slug}`} className="serif">
              {g.name}
            </Link>
            <br />
            <span className="hint">{[g.city, g.verified && "Verified", !g.claimed && "Unclaimed"].filter(Boolean).join(" · ")}</span>
            {g.specialisms.length > 0 && (
              <>
                <br />
                <span className="hint">{g.specialisms.slice(0, 3).join(", ")}</span>
              </>
            )}
            {g.works > 0 && (
              <>
                <br />
                <span className="hint">{count(g.works, "work", "works")}</span>
              </>
            )}
            {g.status && (
              <>
                <br />
                <span className={g.status.open ? "open" : "hint"}>{g.status.text}</span>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
