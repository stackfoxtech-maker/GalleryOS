import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MAP_TILES } from "../../../lib/map";
import { pageOf, publicApi } from "../../../lib/public";
import { PinMap } from "../../pin-map";
import { address, kept, without, type Query } from "../browse";
import { ShowList, showDates, showDay, status, type ShowItem } from "../show-card";
import { Pages } from "../work-card";

type Key = "today" | "closing" | "open" | "upcoming" | "on" | "past";
interface Calendar {
  groups: { key: Key; shows: ShowItem[] }[];
  more: boolean;
  cities: { name: string; n: number }[];
}

export const metadata: Metadata = { title: "Shows · Gallery OS", description: "Exhibitions that are open now, opening soon and closing soon." };
const HEADINGS: Record<Exclude<Key, "on">, string> = { today: "Opening today", closing: "Closing soon", open: "Open now", upcoming: "Coming up", past: "Past shows" };

/**
 * S-PUB-08 shows calendar.
 * shortcut: a day field instead of a small calendar; RSVP is R2.
 */
export default async function ShowsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const applied = kept(query, ["city", "on", "past", "view"]);
  const page = pageOf(query.page);
  const found = await publicApi<Calendar>(address("/shows", { ...without(applied, "view"), page: String(page) }));
  if (!found) notFound();
  const past = applied.past === "1";
  const map = applied.view === "map" && MAP_TILES !== "";
  const all = found.groups.flatMap((g) => g.shows);
  const pins = all.flatMap((s) => (s.pin ? [{ ...s.pin, title: s.title, href: `/show/${s.slug}`, lines: [s.place ?? s.gallery.name, showDates(s), status(s)] }] : []));
  // By the clock at each venue. An opening at noon is "today".
  const evening = (s: ShowItem) => Number(new Date(s.opening_at!).toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: s.timezone })) >= 16;
  const heading = (g: Calendar["groups"][number]) => (g.key === "on" ? `Open on ${showDay(applied.on!)}` : g.key === "today" && g.shows.every(evening) ? "Opening tonight" : HEADINGS[g.key]);
  const on = found.groups.some((g) => g.key !== "upcoming");
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1>Shows</h1>
      <nav aria-label="Which shows" className="tabs">
        <Link href={address("/shows", without(applied, "past"))} aria-current={past ? undefined : "page"}>
          On now and coming
        </Link>
        <Link href={address("/shows", { ...without(applied, "on"), past: "1" })} aria-current={past ? "page" : undefined}>
          Past
        </Link>
      </nav>
      <form action="/shows" className="row-actions city-picker" key={address("", applied)}>
        {past && <input type="hidden" name="past" value="1" />}
        {map && <input type="hidden" name="view" value="map" />}
        <div>
          <label htmlFor="city">City</label>
          <select id="city" name="city" defaultValue={found.cities.find((c) => c.name.toLowerCase() === applied.city?.toLowerCase())?.name ?? ""}>
            <option value="">All cities</option>
            {found.cities.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.n})
              </option>
            ))}
          </select>
        </div>
        {!past && (
          <div>
            <label htmlFor="on">Open on</label>
            <input id="on" name="on" type="date" defaultValue={applied.on} />
          </div>
        )}
        <button className="button-quiet">Show</button>
        {MAP_TILES && all.length > 0 && <Link href={address("/shows", map ? without(applied, "view") : { ...applied, view: "map" })}>{map ? "Hide the map" : "Show on a map"}</Link>}
      </form>
      {map && pins.length > 0 && <PinMap key={address("", applied)} pins={pins} label="Map of these shows. They are listed below it." />}
      {map && pins.length < all.length && <p className="hint">{pins.length === 0 ? "None of these shows has a pin on the map." : `${pins.length} of ${all.length} shows are on the map.`} All are listed below.</p>}
      {!past && !applied.on && !on && found.groups.length > 0 && <p>No show is open today{applied.city && ` in ${applied.city}`}. These come next.</p>}
      {found.groups.map((g) => (
        <section key={g.key} aria-labelledby={g.key}>
          <h2 id={g.key}>{heading(g)}</h2>
          <ShowList shows={g.shows} calendar={g.key === "today" || g.key === "upcoming"} />
        </section>
      ))}
      {(found.groups.length === 0 || !found.groups[0]!.shows.length) && (
        <p>
          No shows{applied.city && ` in ${applied.city}`}
          {applied.on && ` on ${showDay(applied.on)}`} yet. <Link href="/shows">See all shows</Link> or <Link href="/galleries">find a gallery</Link>.
        </p>
      )}
      <Pages page={page} more={found.more} href={address("/shows", applied)} />
    </main>
  );
}
