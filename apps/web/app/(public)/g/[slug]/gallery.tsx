import { cache } from "react";
import { MAP_TILES, type Pin } from "../../../../lib/map";
import { jsonLd, paragraphs, publicApi, whatsapp } from "../../../../lib/public";
import { PinMap } from "../../../pin-map";
import { FollowButton } from "../../follow";
import { WorkGrid, type Work } from "../../work-card";

export type Day = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const DAYS: [Day, string][] = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
];
export const ACCESS: Record<string, string> = {
  step_free: "Step-free entrance",
  lift: "Lift",
  accessible_toilet: "Accessible toilet",
  seating: "Seating",
  parking: "Parking",
  large_print: "Large-print texts",
};

export interface Place {
  name: string | null;
  address: string | null;
  city: string | null;
  timezone: string;
  hours: Partial<Record<Day, [string, string]>>;
  closed: { from: string; to: string; reason: string | null }[];
  access: string[];
  pin?: Pin | null;
}

export interface Gallery {
  slug: string;
  name: string;
  city: string | null;
  claimed: boolean;
  verified: boolean;
  about: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  whatsapp: string | null;
  instagram: string | null;
  specialisms: string[];
  languages: string[];
  by_appointment: boolean;
  cover: { large: string | null; alt: string | null };
  logo: string | null;
  places: (Place & { status: { open: boolean; text: string } | null })[];
  highlights: Work[];
  latest: Work[];
}

export const loadGallery = cache((slug: string) => publicApi<Gallery>(`/galleries/${encodeURIComponent(slug)}`));

/** To the pin where there is one: an Indian address alone often leads to the wrong street. */
export const directions = (p: Pick<Place, "address" | "city" | "pin">) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: p.pin ? `${p.pin.lat},${p.pin.lng}` : [p.address, p.city].filter(Boolean).join(", ") })}`;
const date = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const languages = new Intl.DisplayNames(["en-IN"], { type: "language" });

export function GalleryHead({ gallery: g }: { gallery: Gallery }) {
  const first = g.places[0];
  return (
    <header className="gallery-head">
      {g.cover.large && <img src={g.cover.large} alt={g.cover.alt ?? ""} className="cover" />}
      <div className="page-head">
        {g.logo && <img src={g.logo} alt="" className="logo" />}
        <div className="grow">
          <h1 className="serif">{g.name}</h1>
          <p className="hint">
            {[g.city, g.verified && "Verified gallery", !g.claimed && "Not yet claimed by the gallery"].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      <div className="row-actions">
        {g.claimed && (
          <a href={`/g/${g.slug}/visit#message`} className="button">
            Message
          </a>
        )}
        {!g.claimed && (
          <a href={`/claim/${g.slug}`} className="button">
            Claim this gallery or ask to remove it
          </a>
        )}
        <FollowButton type="gallery" slug={g.slug} from={`/g/${g.slug}`} />
        {g.whatsapp && (
          <a href={whatsapp(g.whatsapp)} className="button button-quiet" rel="noreferrer">
            WhatsApp
          </a>
        )}
        {first && (
          <a href={directions(first)} className="button button-quiet" rel="noreferrer">
            Directions
          </a>
        )}
      </div>
    </header>
  );
}

export function Overview({ gallery: g }: { gallery: Gallery }) {
  const works = g.highlights.length ? g.highlights : g.latest;
  return (
    <>
      {g.about && (
        <section aria-labelledby="about">
          <h2 id="about">About</h2>
          {paragraphs(g.about).map((p, i) => (
            <p key={i} className="lines measure">
              {p}
            </p>
          ))}
          {g.specialisms.length > 0 && <p className="hint">Shows {g.specialisms.join(", ")}</p>}
        </section>
      )}
      {works.length > 0 && (
        <section aria-labelledby="works">
          <h2 id="works">{g.highlights.length ? "Highlights" : "Latest works"}</h2>
          <WorkGrid works={works} ownPage />
        </section>
      )}
    </>
  );
}

export function Visit({ gallery: g }: { gallery: Gallery }) {
  const contacts: [string, string, string][] = [];
  if (g.phone) contacts.push(["Phone", `tel:${g.phone.replace(/[^\d+]/g, "")}`, g.phone]);
  if (g.email) contacts.push(["Email", `mailto:${g.email}`, g.email]);
  if (g.website) contacts.push(["Website", g.website, g.website.replace(/^https?:\/\/(www\.)?|\/$/g, "")]);
  if (g.instagram) contacts.push(["Instagram", `https://www.instagram.com/${g.instagram}/`, `@${g.instagram}`]);
  const pinned = g.places.flatMap((p) => (p.pin ? [{ ...p.pin, title: p.name ?? g.name, href: directions(p), lines: [p.address, "Press the name for directions"] }] : []));
  return (
    <section aria-labelledby="visit" className="stack">
      <h2 id="visit">Visit</h2>
      {g.by_appointment && <p>By appointment. Write or call first.</p>}
      <div className="places">
        {g.places.map((p, i) => (
          <div key={i} className="card">
            <h3>{p.name ?? g.name}</h3>
            <p className="lines">{[p.address, p.city].filter(Boolean).join("\n")}</p>
            <p>
              <a href={directions(p)} rel="noreferrer">
                Directions
              </a>
            </p>
            {p.status && <p className={p.status.open ? "open" : undefined}>{p.status.text}</p>}
            {Object.keys(p.hours).length > 0 && (
              <dl className="facts">
                {DAYS.map(([day, label]) => (
                  <div key={day}>
                    <dt>{label}</dt>
                    <dd>{p.hours[day] ? p.hours[day].join(" to ") : "Closed"}</dd>
                  </div>
                ))}
              </dl>
            )}
            {p.closed.length > 0 && (
              <>
                <h4>Closed on</h4>
                <ul>
                  {p.closed.map((c, n) => (
                    <li key={n}>
                      {date(c.from)}
                      {c.to !== c.from && ` to ${date(c.to)}`}
                      {c.reason && `, ${c.reason}`}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {p.access.length > 0 && <p className="hint">{p.access.map((a) => ACCESS[a] ?? a).join(" · ")}</p>}
          </div>
        ))}
      </div>
      {MAP_TILES && pinned.length > 0 && <PinMap pins={pinned} label={`Map of ${g.name}`} tap />}
      {(contacts.length > 0 || g.languages.length > 0) && (
        <dl className="facts">
          {contacts.map(([label, href, text]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <a href={href} rel="noreferrer">
                  {text}
                </a>
              </dd>
            </div>
          ))}
          {g.languages.length > 0 && (
            <div>
              <dt>Languages</dt>
              <dd>{g.languages.map((l) => languages.of(l) ?? l).join(", ")}</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}

/** schema.org ArtGallery (S-PUB-05). */
export function GalleryJsonLd({ gallery: g }: { gallery: Gallery }) {
  const places = g.places.map((p) => ({
    "@type": "ArtGallery",
    name: p.name && p.name !== g.name ? `${g.name}, ${p.name}` : g.name,
    address: { "@type": "PostalAddress", streetAddress: p.address, ...(p.city && { addressLocality: p.city }) },
    ...(p.pin && { geo: { "@type": "GeoCoordinates", latitude: p.pin.lat, longitude: p.pin.lng } }),
    openingHoursSpecification: DAYS.filter(([d]) => p.hours[d]).map(([d, label]) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: label, opens: p.hours[d]![0], closes: p.hours[d]![1] })),
  }));
  const data = {
    "@context": "https://schema.org",
    ...(places[0] ?? { "@type": "ArtGallery" }),
    name: g.name,
    ...(g.website && { url: g.website }),
    ...(g.phone && { telephone: g.phone }),
    ...(g.cover.large && { image: g.cover.large }),
    ...(places.length > 1 && { department: places.slice(1) }),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(data)} />;
}
