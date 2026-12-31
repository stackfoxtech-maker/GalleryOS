import Link from "next/link";
import type { Pin } from "../../lib/map";

export interface ShowItem {
  slug: string;
  title: string;
  gallery: { slug: string; name: string; verified: boolean };
  city: string | null;
  place: string | null;
  /** The venue's; its days and times are always shown in it (S-PUB-08). */
  timezone: string;
  pin: Pin | null;
  starts_on: string;
  ends_on: string;
  opening_at: string | null;
  state: "upcoming" | "open" | "past";
  days_left: number | null;
  image: { thumb: string | null; alt: string | null };
}

export const showDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const showDates = (s: Pick<ShowItem, "starts_on" | "ends_on">) => (s.starts_on === s.ends_on ? showDay(s.starts_on) : `${showDay(s.starts_on)} to ${showDay(s.ends_on)}`);

/** "Tue, 5 Jan, 6:30 pm IST", by the clock at the venue. */
export const openingTime = (s: Pick<ShowItem, "timezone"> & { opening_at: string }) =>
  new Date(s.opening_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: s.timezone, timeZoneName: "short" });

export function status(s: ShowItem): string {
  if (s.state === "past") return `Ended ${showDay(s.ends_on)}`;
  if (s.state === "upcoming") return `Opens ${showDay(s.starts_on)}`;
  if (s.days_left === 0) return "Last day";
  return s.days_left! <= 14 ? `Open, ${s.days_left} ${s.days_left === 1 ? "day" : "days"} left` : "Open now";
}

/** `calendar` adds a link to each show's calendar file. */
export function ShowList({ shows, rail = false, ownPage = false, calendar = false }: { shows: ShowItem[]; rail?: boolean; ownPage?: boolean; calendar?: boolean }) {
  return (
    <ul className={rail ? "works works-rail" : "works"}>
      {shows.map((s) => (
        <li key={s.slug}>
          <Link href={`/show/${s.slug}`} className="work-image">
            {s.image.thumb ? <img src={s.image.thumb} alt={s.image.alt || s.title} loading="lazy" /> : <span className="visually-hidden">{s.title}</span>}
          </Link>
          <p>
            <Link href={`/show/${s.slug}`} className="serif">
              {s.title}
            </Link>
            <br />
            {!ownPage && (
              <>
                <Link href={`/g/${s.gallery.slug}`}>{s.gallery.name}</Link>
                <br />
              </>
            )}
            <span className="hint">
              {s.city && (
                <>
                  {s.city}
                  <br />
                </>
              )}
              {showDates(s)}
            </span>
            <br />
            <span className={s.state === "open" ? "open" : undefined}>{status(s)}</span>
            {s.opening_at && new Date(s.opening_at) > new Date() && (
              <>
                <br />
                <span className="hint">Opening {openingTime({ ...s, opening_at: s.opening_at })}</span>
              </>
            )}
            {calendar && (
              <>
                <br />
                <a href={`/show/${s.slug}/calendar.ics`}>
                  Add to calendar<span className="visually-hidden">: {s.title}</span>
                </a>
              </>
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}
