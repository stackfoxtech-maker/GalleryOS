import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import { addProofs, retireCopy, saveCopyPrice } from "../../actions";

export const metadata: Metadata = { title: "Editions · Gallery OS" };

interface Copy {
  kind: "numbered" | "ap" | "hc";
  no: number;
  label: string;
  price_minor?: number | null;
  retired_reason: string | null;
  status: "available" | "on_hold" | "sold" | "retired";
}

interface Editions {
  id: string;
  title: string;
  edition_size: number;
  retail_price_minor?: number | null;
  currency: string;
  copies: Copy[];
}

const STATUS = { available: "Available", on_hold: "On hold", sold: "Sold", retired: "Retired" } as const;

/** S-INV-05 editions and multiples. */
export default async function EditionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const can = (key: string) => gallery.permissions.includes(key);
  let work: Editions;
  try {
    work = await api(`/v1/artworks/${encodeURIComponent((await params).id)}/editions`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const money = (minor: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: work.currency }).format(minor / 100);
  const numbered = work.copies.filter((c) => c.kind === "numbered");
  const proofs = work.copies.length - numbered.length;
  const count = (status: Copy["status"]) => numbered.filter((c) => c.status === status).length;
  const showPrice = work.copies.some((c) => "price_minor" in c);

  return (
    <>
      <p className="hint">
        <Link href={`/app/inventory/${work.id}`}>{work.title}</Link>
      </p>
      <h1>Edition of {work.edition_size}</h1>
      <p>
        {count("available")} available, {count("on_hold")} on hold, {count("sold")} sold, {count("retired")} retired
        {proofs > 0 && `, and ${proofs} ${proofs === 1 ? "proof" : "proofs"}`}
        {work.edition_size > numbered.length && `. Showing the first ${numbered.length} copies`}.
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Copy</th>
            <th scope="col">Status</th>
            {showPrice && <th scope="col">Price</th>}
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {work.copies.map((c) => {
            const copy = c.kind === "numbered" ? String(c.no) : `${c.kind}-${c.no}`;
            const name = <span className="visually-hidden"> copy {c.label}</span>;
            return (
              <tr key={copy}>
                <th scope="row">{c.label}</th>
                <td>
                  {STATUS[c.status]}
                  {c.retired_reason && <span className="hint">: {c.retired_reason}</span>}
                </td>
                {showPrice && (
                  <td>
                    {can("inventory.price.write") && c.status !== "sold" && c.status !== "retired" ? (
                      <ActionForm action={saveCopyPrice.bind(null, work.id, copy)} className="inline">
                        <label htmlFor={`price-${copy}`} className="visually-hidden">
                          Price of copy {c.label}
                        </label>
                        <input
                          id={`price-${copy}`}
                          name="price"
                          inputMode="decimal"
                          size={10}
                          defaultValue={c.price_minor == null ? "" : c.price_minor / 100}
                          placeholder={work.retail_price_minor == null ? "" : String(work.retail_price_minor / 100)}
                        />
                        <button type="submit" className="button-quiet">
                          Save{name}
                        </button>
                      </ActionForm>
                    ) : (c.price_minor ?? work.retail_price_minor) != null ? (
                      money((c.price_minor ?? work.retail_price_minor)!)
                    ) : (
                      "—"
                    )}
                  </td>
                )}
                <td>
                  {c.status === "available" && (
                    <div className="row-actions">
                      {can("sales.hold.write") && <Link href={`/app/holds/new?artwork=${work.id}&copy=${copy}`}>Hold{name}</Link>}
                      {can("sales.offer.write") && <Link href={`/app/offers/new?artwork=${work.id}&copy=${copy}`}>Offer{name}</Link>}
                      {can("sales.invoice.draft") && <Link href={`/app/invoices/new?artwork=${work.id}&copy=${copy}`}>Invoice{name}</Link>}
                    </div>
                  )}
                  {can("inventory.work.write") && c.status === "available" && (
                    <details>
                      <summary>Retire{name}</summary>
                      <ActionForm action={retireCopy.bind(null, work.id, copy, true)}>
                        <div className="field">
                          <label htmlFor={`reason-${copy}`}>Reason</label>
                          <input id={`reason-${copy}`} name="reason" maxLength={300} placeholder="Damaged, never printed ..." />
                        </div>
                        <button type="submit" className="button-quiet">
                          Retire
                        </button>
                      </ActionForm>
                    </details>
                  )}
                  {can("inventory.work.write") && c.status === "retired" && (
                    <ActionForm action={retireCopy.bind(null, work.id, copy, false)}>
                      <button type="submit" className="button-quiet">
                        Bring back{name}
                      </button>
                    </ActionForm>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">A copy without its own price has the work&apos;s price. To change the edition size, edit the work.</p>
      {can("inventory.work.write") && (
        <section className="card stack" aria-labelledby="proofs">
          <h2 id="proofs">Add proofs</h2>
          <ActionForm action={addProofs.bind(null, work.id)}>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="kind">Kind</label>
                <select id="kind" name="kind">
                  <option value="ap">Artist&apos;s proof (AP)</option>
                  <option value="hc">Hors commerce (HC)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="count">How many</label>
                <input id="count" name="count" inputMode="numeric" defaultValue={1} required />
              </div>
            </div>
            <button type="submit" className="button-quiet">
              Add
            </button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
