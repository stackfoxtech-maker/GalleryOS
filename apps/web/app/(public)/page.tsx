import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { publicApi } from "../../lib/public";
import { address, CATEGORIES, kept, PRICES, type Query } from "./browse";
import { GalleryList, type GalleryItem } from "./gallery-card";
import { ShowList, type ShowItem } from "./show-card";
import { WorkGrid, type Work } from "./work-card";

type Tile = { value: string; n: number };
type Module = { id: string; title: string; reason: string | null } & ({ type: "works"; items: Work[] } | { type: "galleries"; items: GalleryItem[] } | { type: "shows"; items: ShowItem[] } | { type: "categories" | "prices"; items: Tile[] });
interface Home {
  modules: Module[];
  cities: { name: string; n: number }[];
}

export const metadata: Metadata = { title: "Gallery OS: art from galleries across India", description: "Find artworks, artists and galleries, and ask the gallery directly." };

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
    case "categories":
      return tiles("category", CATEGORIES, m.items);
    case "prices":
      return tiles("price", PRICES, m.items);
    default:
      return null;
  }
}

/**
 * S-PUB-01 home: the API decides the modules and their order.
 * shortcut: no hero (H3) yet; it comes with home curation.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<Query> }) {
  const { city } = kept(await searchParams, ["city"]);
  const home = (await publicApi<Home>(address("/home", city ? { city } : {}))) ?? { modules: [], cities: [] };
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1 className="serif">Art from galleries across India</h1>
      {home.cities.length > 1 && (
        <form action="/" className="row-actions city-picker">
          <div>
            <label htmlFor="city">Your city</label>
            <select id="city" name="city" defaultValue={home.cities.find((c) => c.name.toLowerCase() === city?.toLowerCase())?.name ?? ""}>
              <option value="">All of India</option>
              {home.cities.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </div>
          <button className="button-quiet">Show</button>
        </form>
      )}
      {home.modules.map((m) => {
        const body = content(m);
        return (
          body && (
            <section key={m.id} aria-labelledby={m.id}>
              <h2 id={m.id}>{m.title}</h2>
              {m.reason && <p className="hint">{m.reason}</p>}
              {body}
            </section>
          )
        );
      })}
      <section className="card" aria-labelledby="H16">
        <h2 id="H16">List your gallery</h2>
        <p>Keep your inventory, enquiries and invoices in one place, and show your works here.</p>
        <Link href="/auth?next=/app/new" className="button">
          List your gallery
        </Link>
        <p className="hint">
          Already listed here? <Link href="/galleries">Find your gallery</Link> and claim its page.
        </p>
      </section>
    </main>
  );
}
