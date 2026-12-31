import Link from "next/link";
import type { ReactNode } from "react";
import { address, CATEGORIES, PRICES } from "./browse";
import { GalleryList, type GalleryItem } from "./gallery-card";
import { ShowList, showDates, status, type ShowItem } from "./show-card";
import { WorkGrid, type Work } from "./work-card";

type Slide = { headline: string | null; image: { large: string | null; alt: string | null } } & ({ kind: "show"; show: ShowItem } | { kind: "gallery"; gallery: { slug: string; name: string; city: string | null; verified: boolean } });
type Tile = { value: string; n: number };
type Module = { id: string; title: string; reason: string | null } & ({ type: "works"; items: Work[] } | { type: "galleries"; items: GalleryItem[] } | { type: "shows"; items: ShowItem[] } | { type: "hero"; items: Slide[] } | { type: "categories" | "prices"; items: Tile[] });
export interface Home {
  modules: Module[];
  cities: { name: string; n: number }[];
}

/** H3: one row that scrolls and snaps, and never moves by itself. The first picture is what a visitor waits for, so it loads first. */
function Hero({ slides }: { slides: Slide[] }) {
  return (
    <ul className="hero" tabIndex={slides.length > 1 ? 0 : undefined} aria-label="Featured">
      {slides.map((s, i) => {
        const [href, name, line] =
          s.kind === "show" ? [`/show/${s.show.slug}`, s.show.title, [s.show.gallery.name, s.show.city, showDates(s.show), status(s.show)]] : [`/g/${s.gallery.slug}`, s.gallery.name, [s.gallery.city, s.gallery.verified && "Verified gallery"]];
        return (
          <li key={href}>
            {s.image.large && <img src={s.image.large} alt={s.image.alt || name} {...(i === 0 ? { fetchPriority: "high" as const } : { loading: "lazy" as const })} />}
            <div>
              {s.headline && <p>{s.headline}</p>}
              <h2 className="serif">
                <Link href={href}>{name}</Link>
              </h2>
              <p>{line.filter(Boolean).join(" · ")}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const tiles = (name: "category" | "price", words: Record<string, string>, items: Tile[]) => (
  <ul className="chips">
    {items.map((t) => (
      <li key={t.value}>
        <Link href={address("/artworks", { [name]: t.value })}>
          {words[t.value] ?? t.value} ({t.n})
        </Link>
      </li>
    ))}
  </ul>
);

/** A module this page does not know is left out, so the API can add one first (§9.2). */
function content(m: Module): ReactNode {
  switch (m.type) {
    case "works":
      return <WorkGrid works={m.items} rail />;
    case "galleries":
      return <GalleryList galleries={m.items} />;
    case "shows":
      return (
        <>
          <ShowList shows={m.items} rail />
          <Link href="/shows">All shows</Link>
        </>
      );
    case "hero":
      return <Hero slides={m.items} />;
    case "categories":
      return tiles("category", CATEGORIES, m.items);
    case "prices":
      return tiles("price", PRICES, m.items);
    default:
      return null;
  }
}

/** The modules in the order the API gives them. */
export function Modules({ modules }: { modules: Module[] }) {
  return modules.map((m) => {
    const body = content(m);
    return (
      body &&
      (m.type === "hero" ? (
        <section key={m.id} aria-label="Featured">
          {body}
        </section>
      ) : (
        <section key={m.id} aria-labelledby={m.id}>
          <h2 id={m.id}>{m.title}</h2>
          {m.reason && <p className="hint">{m.reason}</p>}
          {body}
        </section>
      ))
    );
  });
}
