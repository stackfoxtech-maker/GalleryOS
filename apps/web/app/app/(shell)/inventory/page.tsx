import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { address, count, kept, without, type Query } from "../../../(public)/browse";
import { ActionForm } from "../../action-form";
import { CATEGORIES, STATUS_LABELS } from "./artwork-fields";
import { COLUMNS, money, OWNERSHIP, upper, USUAL, where, type Row } from "./columns";
import { Ticked } from "./ticked";
import { removeView, saveView } from "./actions";

export const metadata: Metadata = { title: "Inventory · Gallery OS" };

const FILTERS = ["q", "status", "place", "category", "ownership", "public"] as const;
const SORTS: Record<string, string> = { updated: "Changed last", title: "Title", artist: "Artist", number: "Inventory number", "price-up": "Price, low to high", "price-down": "Price, high to low" };
const HERE = "/app/inventory";

/** S-INV-01 inventory list. What is chosen is in the address, so a saved view is an address with a name. */
export default async function InventoryPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const can = (key: string) => gallery.permissions.includes(key);
  const query = await searchParams;
  const columns = Object.entries(COLUMNS).filter(([, c]) => !c.needs || can(c.needs));
  const asked = [query.cols ?? []].flat().flatMap((c) => c.split(","));
  const shown = columns.filter(([key]) => (asked.some((c) => c in COLUMNS) ? asked : USUAL).includes(key));
  const applied = { ...kept(query, [...FILTERS, "sort", "view"]), ...(asked.some((c) => c in COLUMNS) && { cols: shown.map(([key]) => key).join(",") }) } as Record<string, string>;
  const filtered = FILTERS.some((f) => applied[f]);
  const grid = applied.view === "grid";
  const page = Math.max(1, Math.trunc(Number(query.page)) || 1);

  const tenant = { tenant: gallery.id };
  const [{ works, total, more, counts }, views] = await Promise.all([
    api<{ works: Row[]; total: number; more: boolean; counts: Record<string, number> }>(address("/v1/artworks", { ...without(without(applied, "view"), "cols"), page: String(page) }), tenant),
    api<{ id: string; name: string; query: string }[]>("/v1/saved-views", tenant),
  ]);
  const now = new URLSearchParams(applied).toString();
  const canLabel = can("inventory.link.write") || can("inventory.location.write");
  const actions = [
    can("inventory.work.write") && ["/app/inventory/bulk", "Change"],
    can("inventory.location.write") && ["/app/inventory/move", "Move"],
    can("exhibition.project.write") && ["/app/inventory/to-show", "Add to a show"],
    can("catalogue.publication.write") && ["/app/catalogue/quick", "Price list or tear sheets"],
    canLabel && ["/app/inventory/labels", "Labels"],
  ].filter((a): a is [string, string] => Boolean(a));
  const box = (w: Row) => actions.length > 0 && <input type="checkbox" name="id" value={w.id} aria-label={`Choose ${w.title}`} data-price={w.retail_price_minor ?? undefined} data-currency={w.currency} />;
  const select = (name: string, label: string, any: string, options: [string, string][]) => (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <select id={name} name={name} defaultValue={applied[name] ?? ""}>
        <option value="">{any}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      <div className="page-head">
        <h1>Inventory</h1>
        <p className="row-actions">
          {can("inventory.work.write") && (
            <Link href="/app/inventory/new" className="button">
              Add work
            </Link>
          )}
          {can("inventory.import.run") && (
            <Link href="/app/imports" className="button button-quiet">
              Import
            </Link>
          )}
        </p>
      </div>
      {views.length > 0 && (
        <nav aria-label="Saved views">
          <ul className="chips">
            {views.map((v) => (
              <li key={v.id}>
                <Link href={`${HERE}?${v.query}`} aria-current={v.query === now ? "page" : undefined}>
                  {v.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <form className="card" role="search" action={HERE} key={now}>
        {applied.status && <input type="hidden" name="status" value={applied.status} />}
        {grid && <input type="hidden" name="view" value="grid" />}
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" type="search" defaultValue={applied.q} maxLength={100} placeholder="Title, artist or number" />
        </div>
        <details className="field" open={Object.keys(without(without(without(applied, "q"), "status"), "view")).length > 0}>
          <summary>{grid ? "Filters and order" : "Filters, order and columns"}</summary>
          <div className="grid-3">
            {select("place", "Where", "Any place", [...gallery.locations.map((l): [string, string] => [l.id, l.name]), ["out", "With someone else"]])}
            {select("category", "Category", "Any category", CATEGORIES.map((c) => [c, upper(c)]))}
            {select("ownership", "Ownership", "Any ownership", Object.entries(OWNERSHIP))}
            {select("public", "Public page", "Either", [["yes", "Public"], ["no", "Not public"]])}
            {select("sort", "Sort by", "Added last", Object.entries(SORTS).filter(([key]) => !key.startsWith("price") || can("inventory.price.read")))}
          </div>
          {!grid && (
            <fieldset className="field">
              <legend>Columns</legend>
              <div className="choices">
                {columns.map(([key, c]) => (
                  <label key={key}>
                    <input type="checkbox" name="cols" value={key} defaultChecked={shown.some(([k]) => k === key)} /> {c.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </details>
        <button type="submit">Show</button>
      </form>
      <nav aria-label="Availability">
        <ul className="chips">
          {[["", "All"], ...Object.entries(STATUS_LABELS)].map(([status, label]) => {
            const n = status ? (counts[status!] ?? 0) : Object.entries(counts).reduce((sum, [s, c]) => sum + (s === "archived" ? 0 : c), 0);
            if (status && !n && applied.status !== status) return null;
            return (
              <li key={status}>
                <Link href={address(HERE, { ...without(applied, "status"), ...(status && { status }) })} aria-current={(applied.status ?? "") === status ? "page" : undefined}>
                  {status === "draft" ? "Draft" : label} ({n.toLocaleString("en-IN")})
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <p className="row-actions">
        <span role="status">{count(total, "work", "works")}</span>
        <Link href={address(HERE, grid ? without(applied, "view") : { ...applied, view: "grid" })}>{grid ? "Show as a table" : "Show as pictures"}</Link>
        {(filtered || applied.sort || applied.cols) && <Link href={HERE}>Clear all</Link>}
      </p>

      {works.length === 0 ? (
        <section className="card">
          <h2>{filtered ? "No works match" : "No works yet"}</h2>
          {can("inventory.work.write") && !filtered && (
            <p>
              <Link href="/app/inventory/new">Add your first work</Link>. You will need at least one artist. Or <Link href="/app/imports">import a spreadsheet</Link>.
            </p>
          )}
        </section>
      ) : (
        <form action={actions[0]?.[0]} key={`${now}&page=${page}`}>
          {grid ? (
            <ul className="works">
              {works.map((w) => (
                <li key={w.id}>
                  <Link href={`${HERE}/${w.id}`} className="work-image" tabIndex={-1} aria-hidden>
                    {w.thumb && <img src={w.thumb} alt="" loading="lazy" />}
                  </Link>
                  <div className="pick">
                    {box(w)}
                    <span>
                      <Link href={`${HERE}/${w.id}`} className="serif">
                        {w.title}
                      </Link>
                      <br />
                      <span className="hint">
                        {w.artist} · {w.inventory_no}
                      </span>
                      <br />
                      <span className={`tag tag-${w.status}`}>{STATUS_LABELS[w.status]}</span> {w.places.length > 0 && where(w)}
                      {w.retail_price_minor != null && (
                        <>
                          <br />
                          {money(w.retail_price_minor, w.currency)}
                        </>
                      )}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <table>
              <thead>
                <tr>
                  {actions.length > 0 && (
                    <th scope="col">
                      <span className="visually-hidden">Choose</span>
                    </th>
                  )}
                  <th scope="col">
                    <span className="visually-hidden">Image</span>
                  </th>
                  <th scope="col">Work</th>
                  {shown.map(([key, c]) => (
                    <th key={key} scope="col">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {works.map((w) => (
                  <tr key={w.id}>
                    {actions.length > 0 && <td>{box(w)}</td>}
                    <td className="thumb-cell">{w.thumb ? <img src={w.thumb} alt="" width={64} height={64} className="thumb" loading="lazy" /> : <span className="thumb" />}</td>
                    <td>
                      <Link href={`${HERE}/${w.id}`}>{w.title}</Link>
                      <br />
                      <span className="hint">
                        {w.artist}
                        {w.year_made && `, ${w.year_made}`}
                      </span>
                    </td>
                    {shown.map(([key, c]) => (
                      <td key={key} data-label={`${c.label}: `}>
                        {c.cell(w)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {actions.length > 0 && (
            <div className="tick-bar">
              <Ticked />
              <p className="row-actions" role="group" aria-label="With the ticked works">
                {actions.map(([to, label]) => (
                  <button key={to} type="submit" formAction={to} className="button-quiet">
                    {label}
                  </button>
                ))}
              </p>
            </div>
          )}
        </form>
      )}
      {(page > 1 || more) && (
        <p className="row-actions">
          {page > 1 && <Link href={address(HERE, { ...applied, page: String(page - 1) })}>Earlier</Link>}
          <span>Page {page}</span>
          {more && <Link href={address(HERE, { ...applied, page: String(page + 1) })}>More works</Link>}
        </p>
      )}
      <details className="card">
        <summary>Saved views</summary>
        <ActionForm action={saveView.bind(null, now)}>
          <div className="field">
            <label htmlFor="view-name">Name for what you see now</label>
            <input id="view-name" name="name" maxLength={40} required placeholder="Available in the store" aria-describedby="view-hint" />
            <p id="view-hint" className="hint">
              Keeps the search, the filters, the order and the columns. Only you see it. The same name replaces the old view.
            </p>
          </div>
          <button type="submit">Save this view</button>
        </ActionForm>
        {views.map((v) => (
          <ActionForm key={v.id} action={removeView.bind(null, v.id)}>
            <p className="row-actions">
              {v.name}
              <button type="submit" className="button-quiet">
                Remove<span className="visually-hidden"> {v.name}</span>
              </button>
            </p>
          </ActionForm>
        ))}
      </details>
    </>
  );
}
