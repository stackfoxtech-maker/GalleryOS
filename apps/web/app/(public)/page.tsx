import type { Metadata } from "next";
import Link from "next/link";
import { publicApi } from "../../lib/public";
import { address, kept, type Query } from "./browse";
import { Modules, type Home } from "./home";

export const metadata: Metadata = { title: "Gallery OS: art from galleries across India", description: "Find artworks, artists and galleries, and ask the gallery directly." };

/** S-PUB-01 home: the API decides the modules and their order, as an editor laid them out (S-ADM-06). */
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
      <Modules modules={home.modules} />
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
