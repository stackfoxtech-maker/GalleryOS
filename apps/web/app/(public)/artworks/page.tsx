import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageOf, publicApi } from "../../../lib/public";
import { STYLES, SUBJECTS } from "../../../lib/works";
import { address, CATEGORIES, count, kept, ORIENTATIONS, PRICES, SIZES, SORTS, VIEWS, without, type Query } from "../browse";
import { Pages, WorkGrid, type Work } from "../work-card";

type Facet = { value: string; n: number }[];
interface Results {
  works: Work[];
  total: number;
  more: boolean;
  facets: { category: Facet; style: Facet; subject: Facet; price: Facet; city: Facet };
  /** When nothing matches: the filters to leave out, and what each would give. */
  relax: { filter: string; n: number }[];
}

const FILTERS = ["q", "category", "style", "subject", "price", "size", "orientation", "city", "artist", "gallery", "available", "verified", "no_ai"] as const;
type Props = { searchParams: Promise<Query> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { category, ...others } = kept(await searchParams, [...FILTERS, "sort", "view"]);
  const name = category && CATEGORIES[category];
  // One indexed page per medium; the other combinations are the same works again.
  return { title: `${name ?? "Artworks"} · Gallery OS`, robots: Object.keys(others).length ? { index: false } : undefined };
}

/** How an applied filter reads on its chip. */
const chip = (name: string, value: string) =>
  ({ q: `“${value}”`, category: CATEGORIES[value], style: STYLES[value], subject: SUBJECTS[value], price: PRICES[value], size: SIZES[value], orientation: ORIENTATIONS[value], artist: "One artist", gallery: "One gallery", available: "Available now", verified: "Verified galleries", no_ai: "Made without AI" })[name] ?? value;

/** A choice with how many works it would leave. The applied one stays in the list even at zero. */
function Choice({ name, label, any, value, facet, words }: { name: string; label: string; any: string; value?: string; facet?: Facet; words?: Record<string, string> }) {
  const options = facet ? facet.map((f) => [f.value, `${words?.[f.value] ?? f.value} (${f.n})`]) : Object.entries(words!);
  if (value && !options.some(([v]) => v!.toLowerCase() === value.toLowerCase())) options.push([value, words?.[value] ?? value]);
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <select id={name} name={name} defaultValue={options.find(([v]) => v!.toLowerCase() === value?.toLowerCase())?.[0] ?? ""}>
        <option value="">{any}</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** S-PUB-02 browse artworks: a plain form, so every filter is in the address and works without script. */
export default async function ArtworksPage({ searchParams }: Props) {
  const query = await searchParams;
  const applied = kept(query, FILTERS);
  const { sort, view = "" } = kept(query, ["sort", "view"]);
  const asked = { ...applied, ...(sort && { sort }) };
  const size = view in VIEWS ? view : "";
  const all = { ...asked, ...(size && { view: size }) };
  const page = pageOf(query.page);
  const found = await publicApi<Results>(address("/artworks", { ...asked, page: String(page) }));
  if (!found) notFound();
  const chips = Object.entries(applied);
  const { category, style, subject, price, city } = found.facets;
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1>{(applied.category && CATEGORIES[applied.category]) ?? "Artworks"}</h1>
      <form action="/artworks" className="card browse" key={address("", all)}>
        {applied.artist && <input type="hidden" name="artist" value={applied.artist} />}
        {applied.gallery && <input type="hidden" name="gallery" value={applied.gallery} />}
        {size && <input type="hidden" name="view" value={size} />}
        <div className="grid-3">
          <div className="field">
            <label htmlFor="q">Words</label>
            <input id="q" name="q" type="search" defaultValue={applied.q} maxLength={100} placeholder="Title, artist, material" />
          </div>
          <Choice name="category" label="Medium" any="Any medium" value={applied.category} facet={category} words={CATEGORIES} />
          <Choice name="style" label="Style" any="Any style" value={applied.style} facet={style} words={STYLES} />
          <Choice name="subject" label="Subject" any="Any subject" value={applied.subject} facet={subject} words={SUBJECTS} />
          <Choice name="price" label="Price" any="Any price" value={applied.price} facet={Object.keys(PRICES).flatMap((k) => price.filter((p) => p.value === k))} words={PRICES} />
          <Choice name="size" label="Size, by the longer side" any="Any size" value={applied.size} words={SIZES} />
          <Choice name="orientation" label="Shape" any="Any shape" value={applied.orientation} words={ORIENTATIONS} />
          <Choice name="city" label="City" any="Any city" value={applied.city} facet={city} />
          <div className="field">
            <label htmlFor="sort">Sort by</label>
            <select id="sort" name="sort" defaultValue={sort ?? ""}>
              {Object.entries(SORTS).map(([v, text]) => (
                <option key={v} value={v === "recommended" ? "" : v}>
                  {text}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="row-actions choices">
          <label>
            <input type="checkbox" name="available" value="1" defaultChecked={applied.available === "1"} /> Available now
          </label>
          <label>
            <input type="checkbox" name="verified" value="1" defaultChecked={applied.verified === "1"} /> Verified galleries only
          </label>
          <label>
            <input type="checkbox" name="no_ai" value="1" defaultChecked={applied.no_ai === "1"} /> Made without AI
          </label>
          <button>Show works</button>
        </div>
      </form>
      <p role="status">{count(found.total, "work", "works")}</p>
      {chips.length > 0 && found.total > 0 && (
        <ul className="chips" aria-label="Applied filters">
          {chips.map(([name, value]) => (
            <li key={name}>
              <Link href={address("/artworks", without(all, name))}>
                <span className="visually-hidden">Remove </span>
                {chip(name, value)} <span aria-hidden="true">×</span>
              </Link>
            </li>
          ))}
          <li>
            <Link href="/artworks">Clear all</Link>
          </li>
        </ul>
      )}
      {found.works.length > 0 && (
        <>
          <nav aria-label="Picture size" className="row-actions picture-size">
            <span className="hint">Pictures</span>
            {Object.entries(VIEWS).map(([v, label]) => (
              <Link key={v} href={address("/artworks", { ...asked, ...(v && { view: v }), ...(page > 1 && { page: String(page) }) })} aria-current={v === size || undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <WorkGrid works={found.works} size={size} />
        </>
      )}
      {found.total === 0 && (
        <section aria-labelledby="none">
          <h2 id="none">No works match all of this</h2>
          {found.relax.length > 0 && (
            <>
              <p>Try without one of these:</p>
              <ul className="plain-list">
                {found.relax.map(({ filter, n }) => (
                  <li key={filter}>
                    <Link href={address("/artworks", without(all, filter))}>Remove {chip(filter, applied[filter] ?? "")}</Link> <span className="hint">{count(n, "work", "works")}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {chips.length > 0 ? (
            <p>
              {applied.q && (
                <>
                  <Link href={address("/search", { q: applied.q })}>Search artists, galleries and shows for “{applied.q}”</Link>, or{" "}
                </>
              )}
              <Link href="/artworks">see all works</Link>.
            </p>
          ) : (
            <p>Galleries have not listed works yet.</p>
          )}
        </section>
      )}
      <Pages page={page} more={found.more} href={address("/artworks", all)} />
    </main>
  );
}
