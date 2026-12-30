import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { STATUS_LABELS } from "./artwork-fields";

export const metadata: Metadata = { title: "Inventory · Gallery OS" };

interface Row {
  id: string;
  inventory_no: string;
  title: string;
  artist: string;
  year_made: number | null;
  status: string;
  published_at: string | null;
  retail_price_minor?: number | null;
  currency: string;
  thumb: string | null;
}

export const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);

/**
 * S-INV-01 inventory list.
 * shortcut: one table view with search and status filter; saved views, grid, column chooser and bulk actions
 * come with bulk edit (S-INV-06).
 */
export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; before?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const { q, status, before } = await searchParams;
  const query = new URLSearchParams(Object.entries({ q, status, before }).filter((e): e is [string, string] => Boolean(e[1])));
  const { works, next } = await api<{ works: Row[]; next: string | null }>(`/v1/artworks?${query}`, { tenant: gallery.id });
  const canAdd = gallery.permissions.includes("inventory.work.write");

  return (
    <>
      <div className="page-head">
        <h1>Inventory</h1>
        {canAdd && (
          <Link href="/app/inventory/new" className="button">
            Add work
          </Link>
        )}
      </div>
      <form className="filters" role="search">
        <label htmlFor="q" className="visually-hidden">
          Search
        </label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder="Title, artist or inventory number" />
        <label htmlFor="status-filter" className="visually-hidden">
          Availability
        </label>
        <select id="status-filter" name="status" defaultValue={status ?? ""}>
          <option value="">Any availability</option>
          {Object.entries(STATUS_LABELS)
            .filter(([s]) => s !== "archived")
            .map(([s, label]) => (
              <option key={s} value={s}>
                {label}
              </option>
            ))}
        </select>
        <button type="submit" className="button-quiet">
          Search
        </button>
      </form>

      {works.length === 0 ? (
        <section className="card">
          <h2>{q || status ? "No works match" : "No works yet"}</h2>
          {canAdd && !q && !status && (
            <p>
              <Link href="/app/inventory/new">Add your first work</Link>. You will need at least one artist.
            </p>
          )}
        </section>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">Image</span>
              </th>
              <th scope="col">Work</th>
              <th scope="col">Inventory no.</th>
              <th scope="col">Availability</th>
              {"retail_price_minor" in (works[0] ?? {}) && <th scope="col">Price</th>}
            </tr>
          </thead>
          <tbody>
            {works.map((w) => (
              <tr key={w.id}>
                <td className="thumb-cell">{w.thumb ? <img src={w.thumb} alt="" width={64} height={64} className="thumb" /> : <span className="thumb" />}</td>
                <td>
                  <Link href={`/app/inventory/${w.id}`}>{w.title}</Link>
                  <br />
                  <span className="hint">
                    {w.artist}
                    {w.year_made && `, ${w.year_made}`}
                  </span>
                </td>
                <td>{w.inventory_no}</td>
                <td>
                  {STATUS_LABELS[w.status]}
                  {w.published_at && <span className="hint"> · Public</span>}
                </td>
                {"retail_price_minor" in w && <td>{w.retail_price_minor != null ? money(w.retail_price_minor, w.currency) : "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {next && (
        <p>
          <Link href={`/app/inventory?${new URLSearchParams({ ...Object.fromEntries(query), before: next })}`}>More works</Link>
        </p>
      )}
    </>
  );
}
