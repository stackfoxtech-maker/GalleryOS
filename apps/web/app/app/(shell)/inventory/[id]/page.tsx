import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { HoldTable, Waitlist, type Hold, type Waiting } from "../../holds/hold-table";
import { AskApproval } from "../../approvals/ask";
import { imageAction, makeQr, saveArtwork, saveImage, setArchived, setPublished } from "../actions";
import { day } from "../../invoices/invoice";
import { ArtworkFields, STATUS_LABELS, type Artwork } from "../artwork-fields";
import { ImageUpload } from "./image-upload";

export const metadata: Metadata = { title: "Work · Gallery OS" };

interface Image {
  id: string;
  width_px: number | null;
  height_px: number | null;
  alt_text: string | null;
  credit: string | null;
  thumb: string | null;
  large: string | null;
}

interface Link_ {
  code: string;
  url: string;
}

/**
 * S-INV-02 artwork record with S-INV-04 images and the wall-label QR of S-INV-08.
 * shortcut: no tabs for sales, documents or history yet; they come with their modules.
 */
export default async function ArtworkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const can = (key: string) => gallery.permissions.includes(key);
  const asks = (action: string) => gallery.may_request.includes(action);
  const tenant = { tenant: gallery.id };
  let work: Artwork & { images: Image[]; missing_to_publish: string[]; places: { name: string; here: boolean; copies: number }[]; agreement?: { id: string; reference: string; party_name: string; ends_on: string | null } | null };
  try {
    work = await api(`/v1/artworks/${encodeURIComponent(id)}`, tenant);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const [artists, links, held] = await Promise.all([
    can("inventory.work.write") ? api<{ id: string; name: string }[]>("/v1/artists", tenant) : [],
    api<Link_[]>(`/v1/short-links?target_type=artwork&target_id=${work.id}`, tenant),
    can("sales.hold.write") ? api<{ holds: Hold[]; waitlist: Waiting[] }>(`/v1/holds?artwork_id=${work.id}`, tenant) : null,
  ]);
  const qr = links[0] ? await api<string>(`/v1/short-links/${links[0].code}/qr.svg`, tenant) : null;
  const publicUrl = `/artwork/${work.slug}`;

  return (
    <>
      <p className="hint">
        <Link href="/app/inventory">Inventory</Link> · {work.inventory_no}
      </p>
      <h1>{work.title}</h1>
      <p className="hint">
        {work.artist}
        {work.year_made && `, ${work.year_made}`}
        {work.edition_size > 1 && (
          <>
            , <Link href={`/app/inventory/${work.id}/editions`}>edition of {work.edition_size}</Link>
          </>
        )}{" "}
        · {STATUS_LABELS[work.status]}
        {work.published_at ? (
          <>
            {" "}
            · Public at <Link href={publicUrl}>{publicUrl}</Link>
          </>
        ) : (
          " · Not public"
        )}
      </p>

      <p>
        <Link href={`/app/inventory/${work.id}/where`}>Where it is</Link>:{" "}
        {work.places.length ? work.places.map((p) => (work.edition_size > 1 ? `${p.name} (${p.copies})` : p.name)).join(", ") : "not recorded yet"}
      </p>
      {work.agreement && (
        <p>
          On consignment from {work.agreement.party_name}, agreement <Link href={`/app/consignments/${work.agreement.id}`}>{work.agreement.reference}</Link>
          {work.agreement.ends_on && ` until ${day(work.agreement.ends_on)}`}.
        </p>
      )}
      {work.agreement === null && !["sold", "returned", "archived"].includes(work.status) && (
        <p className="banner banner-warn">
          This work is consigned, but no signed agreement covers it today, so it cannot be sold. <Link href="/app/consignments">See consignments</Link>
        </p>
      )}

      {(can("inventory.work.publish") || (asks("publish") && !work.published_at)) && work.status !== "archived" && (
        <section className="card stack" aria-labelledby="publishing">
          <h2 id="publishing">Public page</h2>
          {work.published_at ? (
            <ActionForm action={setPublished.bind(null, work.id, false)}>
              <button type="submit" className="button-quiet">
                Take off the public site
              </button>
            </ActionForm>
          ) : work.missing_to_publish.length ? (
            <p>To publish, add {work.missing_to_publish.join(", ")}.</p>
          ) : asks("publish") ? (
            <AskApproval action="publish" entityId={work.id} label="Ask to publish it" />
          ) : (
            <ActionForm action={setPublished.bind(null, work.id, true)}>
              <button type="submit">Publish</button>
            </ActionForm>
          )}
        </section>
      )}

      {can("sales.invoice.draft") && ["available", "on_hold", "reserved"].includes(work.status) && (
        <p>
          <Link href={`/app/invoices/new?artwork=${work.id}`} className="button button-quiet">
            Quote or invoice this work
          </Link>
        </p>
      )}

      {held && (
        <section className="card stack" aria-labelledby="holds">
          <h2 id="holds">Holds</h2>
          {held.holds.length > 0 ? <HoldTable holds={held.holds} onWork /> : <p className="hint">Nobody holds this work.</p>}
          <Waitlist waiting={held.waitlist} />
          {["available", "on_hold", "reserved", "sold"].includes(work.status) && (
            <p>
              <Link href={`/app/holds/new?artwork=${work.id}`} className="button button-quiet">
                {work.status === "available" ? "Place a hold" : "Add to the waitlist"}
              </Link>
            </p>
          )}
        </section>
      )}

      <section className="stack" aria-labelledby="images">
        <h2 id="images">Images</h2>
        {work.images.length === 0 && <p className="hint">No images yet. The first one is the main image.</p>}
        <ul className="media-grid">
          {work.images.map((m, i) => (
            <li key={m.id} className="card">
              {m.thumb ? <img src={m.thumb} alt={m.alt_text ?? ""} className="media-thumb" /> : <p className="hint">Image service not set up</p>}
              <p className="hint">{i === 0 ? "Main image" : `Image ${i + 1}`}</p>
              {can("inventory.media.write") && (
                <>
                  <ActionForm action={saveImage.bind(null, work.id, m.id)}>
                    <div className="field">
                      <label htmlFor={`alt-${m.id}`}>Description for screen readers</label>
                      <input id={`alt-${m.id}`} name="alt_text" defaultValue={m.alt_text ?? ""} maxLength={500} />
                    </div>
                    <div className="field">
                      <label htmlFor={`credit-${m.id}`}>Photo credit</label>
                      <input id={`credit-${m.id}`} name="credit" defaultValue={m.credit ?? ""} maxLength={300} />
                    </div>
                    <button type="submit" className="button-quiet">
                      Save<span className="visually-hidden"> image {i + 1}</span>
                    </button>
                  </ActionForm>
                  <ActionForm action={imageAction.bind(null, work.id, m.id)} className="row-actions">
                    {i > 0 && (
                      <button type="submit" name="do" value="primary" className="button-quiet">
                        Make main image<span className="visually-hidden"> (image {i + 1})</span>
                      </button>
                    )}
                    <button type="submit" name="do" value="remove" className="button-quiet">
                      Remove<span className="visually-hidden"> image {i + 1}</span>
                    </button>
                  </ActionForm>
                </>
              )}
            </li>
          ))}
        </ul>
        {can("inventory.media.write") && (
          <div className="card">
            <ImageUpload artworkId={work.id} />
          </div>
        )}
      </section>

      <section className="card stack" aria-labelledby="label">
        <h2 id="label">Wall label QR and NFC</h2>
        {qr && links[0] ? (
          <>
            <div className="qr" role="img" aria-label={`QR code for ${links[0].url}`} dangerouslySetInnerHTML={{ __html: qr }} />
            <p>
              <a href={links[0].url}>{links[0].url}</a>
            </p>
            <p className="hint">
              {work.published_at ? "Scanning opens this work." : "Until the work is public, scanning shows only the gallery."}{" "}
              <Link href={`/s/${links[0].code}/nfc`}>Write it to an NFC tag</Link>
            </p>
          </>
        ) : can("inventory.link.write") ? (
          <ActionForm action={makeQr.bind(null, work.id)}>
            <button type="submit">Make a QR code</button>
          </ActionForm>
        ) : (
          <p className="hint">No QR code yet.</p>
        )}
      </section>

      {asks("price") && work.status !== "archived" && (
        <section className="card stack" aria-labelledby="new-price">
          <h2 id="new-price">Change the price</h2>
          <p>A director or the owner has to approve a new price.</p>
          <AskApproval action="price" entityId={work.id} label="Ask for this price">
            <div className="field">
              <label htmlFor="new-price-amount">New price ({work.currency})</label>
              <input id="new-price-amount" name="amount" inputMode="decimal" required />
            </div>
          </AskApproval>
        </section>
      )}

      {can("inventory.work.write") && work.status !== "archived" && (
        <section className="card stack" aria-labelledby="details">
          <h2 id="details">Details</h2>
          <ActionForm action={saveArtwork.bind(null, work.id)}>
            <input type="hidden" name="version" value={work.version} />
            <ArtworkFields
              work={work}
              artists={artists}
              currency={work.currency}
              canPrice={can("inventory.price.write")}
              canCost={can("inventory.cost.read")}
            />
            <button type="submit">Save changes</button>
          </ActionForm>
        </section>
      )}

      {(can("inventory.work.archive") || asks("archive")) && (
        <section className="card stack" aria-labelledby="archive">
          <h2 id="archive">{work.status === "archived" ? "Archived" : "Archive"}</h2>
          {work.status === "archived" ? (
            can("inventory.work.archive") && (
              <ActionForm action={setArchived.bind(null, work.id, false)}>
                <button type="submit" className="button-quiet">
                  Restore this work
                </button>
              </ActionForm>
            )
          ) : (
            <>
              <p>Takes the work off your lists and its public page. Its history stays, and it can be restored.</p>
              {can("inventory.work.archive") ? (
                <ActionForm action={setArchived.bind(null, work.id, true)}>
                  <button type="submit" className="button-quiet">
                    Archive this work
                  </button>
                </ActionForm>
              ) : (
                <AskApproval action="archive" entityId={work.id} label="Ask to archive it" />
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
