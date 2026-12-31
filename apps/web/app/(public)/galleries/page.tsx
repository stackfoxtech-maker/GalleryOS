import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageOf, publicApi } from "../../../lib/public";
import { address, count, kept, type Query } from "../browse";
import { GalleryList, type GalleryItem } from "../gallery-card";
import { Pages } from "../work-card";

type Named = { name: string; slug: string; n: number }[];
interface Results {
  galleries: GalleryItem[];
  total: number;
  more: boolean;
  cities: Named;
  specialisms: Named;
}

export const metadata: Metadata = { title: "Galleries · Gallery OS" };
const FILTERS = ["q", "city", "specialism", "verified", "open", "step_free", "sort"] as const;

/**
 * S-PUB-04 gallery directory.
 * shortcut: a list without a map or distance; add both when places have coordinates and a map provider is chosen.
 */
export default async function GalleriesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const applied = kept(query, FILTERS);
  const page = pageOf(query.page);
  const found = await publicApi<Results>(address("/galleries", { ...applied, page: String(page) }));
  if (!found) notFound();
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1>Galleries</h1>
      <form action="/galleries" className="card browse" key={address("", applied)}>
        <div className="grid-3">
          <div className="field">
            <label htmlFor="q">Name or specialism</label>
            <input id="q" name="q" type="search" defaultValue={applied.q} maxLength={100} />
          </div>
          <div className="field">
            <label htmlFor="city">City</label>
            <input id="city" name="city" list="cities" defaultValue={applied.city} maxLength={80} />
            <datalist id="cities">
              {found.cities.map((c) => (
                <option key={c.slug} value={c.name} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor="specialism">Specialism</label>
            <select id="specialism" name="specialism" defaultValue={applied.specialism ?? ""}>
              <option value="">Any</option>
              {found.specialisms.map((s) => (
                <option key={s.slug} value={s.name}>
                  {s.name} ({s.n})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="sort">Sort by</label>
            <select id="sort" name="sort" defaultValue={applied.sort ?? ""}>
              <option value="">Recommended</option>
              <option value="name">Name, A to Z</option>
            </select>
          </div>
        </div>
        <div className="row-actions choices">
          <label>
            <input type="checkbox" name="open" value="1" defaultChecked={applied.open === "1"} /> Open now
          </label>
          <label>
            <input type="checkbox" name="verified" value="1" defaultChecked={applied.verified === "1"} /> Verified
          </label>
          <label>
            <input type="checkbox" name="step_free" value="1" defaultChecked={applied.step_free === "1"} /> Step-free entrance
          </label>
          <button>Show galleries</button>
        </div>
      </form>
      <p role="status">{count(found.total, "gallery", "galleries")}</p>
      {found.total > 0 ? (
        <GalleryList galleries={found.galleries} />
      ) : (
        <section aria-labelledby="none">
          <h2 id="none">No galleries match{applied.city ? ` in ${applied.city}` : " this"}</h2>
          {found.cities.length > 0 && (
            <>
              <p>There are galleries in:</p>
              <ul className="chips">
                {found.cities.slice(0, 12).map((c) => (
                  <li key={c.slug}>
                    <Link href={address("/galleries", { city: c.name })}>
                      {c.name} ({c.n})
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      <Pages page={page} more={found.more} href={address("/galleries", applied)} />
    </main>
  );
}
