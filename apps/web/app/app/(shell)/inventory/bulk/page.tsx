import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { applyBulk } from "../actions";
import { STATUS_LABELS } from "../artwork-fields";
import { bulkBody, type BulkQuery } from "./change";

export const metadata: Metadata = { title: "Change several works · Gallery OS" };

interface State {
  status: string;
  price_visibility: string;
  retail_price_minor?: number | null;
  published: boolean;
}
interface Result {
  id: string;
  title: string;
  inventory_no: string;
  currency: string;
  before: State;
  after: State;
  error: string | null;
}

const PRICES: Record<string, string> = { public: "Price shown", on_request: "Price on request", hidden: "Price hidden" };

/** S-INV-06 bulk edit: choose a change, see it, then apply it. The works come from the ticks in the list. */
export default async function BulkPage({ searchParams }: { searchParams: Promise<BulkQuery> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !can("inventory.work.write")) redirect("/app");
  const query = await searchParams;
  const ids = [query.id ?? []].flat();
  const { body, error, any } = bulkBody(query);
  let results: Result[] = [];
  let refused = error;
  if (ids.length && any && !error) {
    try {
      results = (await api<{ results: Result[] }>("/v1/artworks/bulk", { tenant: gallery.id, method: "POST", body: { ...body, dry_run: true } })).results;
    } catch (e) {
      if (!(e instanceof ApiError) || e.status >= 500) throw e;
      refused = e.message;
    }
  }
  const money = (r: Result, minor?: number | null) => (minor == null ? "no price" : new Intl.NumberFormat("en-IN", { style: "currency", currency: r.currency, maximumFractionDigits: 0 }).format(minor / 100));
  const changes = (r: Result) =>
    [
      r.before.status !== r.after.status && `${STATUS_LABELS[r.before.status]} → ${STATUS_LABELS[r.after.status]}`,
      r.before.retail_price_minor !== r.after.retail_price_minor && `${money(r, r.before.retail_price_minor)} → ${money(r, r.after.retail_price_minor)}`,
      r.before.price_visibility !== r.after.price_visibility && `${PRICES[r.before.price_visibility]} → ${PRICES[r.after.price_visibility]}`,
      r.before.published !== r.after.published && (r.after.published ? "Published" : "Taken off the public site"),
    ].filter(Boolean);
  const good = results.filter((r) => !r.error && changes(r).length);

  return (
    <>
      <p className="hint">
        <Link href="/app/inventory">Inventory</Link>
      </p>
      <h1>
        Change {ids.length} {ids.length === 1 ? "work" : "works"}
      </h1>
      {ids.length === 0 ? (
        <p>
          Tick works in <Link href="/app/inventory">the list</Link> first.
        </p>
      ) : (
        <>
          <form className="card stack">
            {ids.map((id) => (
              <input key={id} type="hidden" name="id" value={id} />
            ))}
            <div className="grid-3">
              <div className="field">
                <label htmlFor="status">Availability</label>
                <select id="status" name="status" defaultValue={query.status ?? ""}>
                  <option value="">Leave as it is</option>
                  {["available", "reserved", "sold", "not_for_sale", "on_loan", "draft"].map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
              {can("inventory.price.write") && (
                <div className="field">
                  <label htmlFor="price">Price</label>
                  <input id="price" name="price" defaultValue={query.price} placeholder="+10% or 50000" aria-describedby="price-hint" />
                  <p id="price-hint" className="hint">
                    A percentage, or one price for all.
                  </p>
                </div>
              )}
              <div className="field">
                <label htmlFor="price_visibility">Price on the public page</label>
                <select id="price_visibility" name="price_visibility" defaultValue={query.price_visibility ?? ""}>
                  <option value="">Leave as it is</option>
                  {Object.entries(PRICES).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              {can("inventory.work.publish") && (
                <div className="field">
                  <label htmlFor="published">Public page</label>
                  <select id="published" name="published" defaultValue={query.published ?? ""}>
                    <option value="">Leave as it is</option>
                    <option value="yes">Publish</option>
                    <option value="no">Take off the public site</option>
                  </select>
                </div>
              )}
              {can("inventory.work.archive") && (
                <div className="field">
                  <label htmlFor="archive">Archive</label>
                  <select id="archive" name="archive" defaultValue={query.archive ?? ""}>
                    <option value="">No</option>
                    <option value="yes">Archive them</option>
                  </select>
                </div>
              )}
            </div>
            <button type="submit">Preview</button>
            {refused && <p className="error">{refused}</p>}
          </form>
          {results.length > 0 && (
            <section className="card stack" aria-labelledby="preview">
              <h2 id="preview">Preview</h2>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Work</th>
                    <th scope="col">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.title} <span className="hint">{r.inventory_no}</span>
                      </td>
                      <td>{r.error ? <span className="error">Left as it is: {r.error}</span> : changes(r).join(", ") || "Nothing to change"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {good.length > 0 && (
                <ActionForm action={applyBulk.bind(null, { ...query, id: good.map((r) => r.id) })}>
                  <button type="submit">
                    Change {good.length} {good.length === 1 ? "work" : "works"}
                  </button>
                </ActionForm>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
