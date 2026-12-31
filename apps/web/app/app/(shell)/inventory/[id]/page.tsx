import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Fragment } from "react";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { STYLES, SUBJECTS } from "../../../../../lib/works";
import { ActionForm } from "../../../action-form";
import { startPost } from "../../posts/actions";
import { HoldTable, Waitlist, type Hold, type Waiting } from "../../holds/hold-table";
import { RecordFiles } from "../../files/record-files";
import { OfferTable, type Offer } from "../../offers/offer";
import { AskApproval } from "../../approvals/ask";
import { makeQr, saveArtwork, setArchived, setPublished } from "../actions";
import { day } from "../../invoices/invoice";
import { ArtworkFields, cap, sizeText, STATUS_LABELS, type Artwork } from "../artwork-fields";
import { money } from "../columns";
import { openTo } from "../drafts";
import { Images, type WorkImage } from "./images";

export const metadata: Metadata = { title: "Work · Gallery OS" };

interface Link_ {
  code: string;
  url: string;
  channel: string | null;
}

/**
 * S-INV-02 artwork record with S-INV-04 images and the wall-label QR of S-INV-08. Its links, copies, places and history are pages of their own.
 */
export default async function ArtworkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const can = (key: string) => gallery.permissions.includes(key);
  const asks = (action: string) => gallery.may_request.includes(action);
  const tenant = { tenant: gallery.id };
  let work: Artwork & { images: WorkImage[]; missing_to_publish: string[]; places: { name: string; here: boolean; copies: number }[]; agreement?: { id: string; reference: string; party_name: string; ends_on: string | null } | null };
  try {
    work = await api(`/v1/artworks/${encodeURIComponent(id)}`, tenant);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const openWork = { status: work.status, public: Boolean(work.published_at) };
  const edit = openTo(gallery, "inventory.work.write", openWork);
  const [artists, shared, held, offers] = await Promise.all([
    edit ? api<{ id: string; name: string }[]>("/v1/artists", tenant) : [],
    api<Link_[]>(`/v1/short-links?target_type=artwork&target_id=${work.id}`, tenant),
    can("sales.hold.write") ? api<{ holds: Hold[]; waitlist: Waiting[] }>(`/v1/holds?artwork_id=${work.id}`, tenant) : null,
    can("sales.offer.write") ? api<{ offers: Offer[] }>(`/v1/offers?artwork_id=${work.id}`, tenant) : null,
  ]);
  const links = shared.filter((l) => l.channel === "wall"); // the others are on the page of links to share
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
      <p>
        <Link href={`/app/inventory/${work.id}/links`}>Videos and links</Link>, for its public page and its label · <Link href={`/app/share?type=artwork&id=${work.id}`}>Links to share</Link>
      </p>
      <p>
        <Link href={`/app/inventory/${work.id}/history`}>History</Link>: its shows, invoices and changes
        {gallery.may_draft_works && (
          <>
            {" "}
            · <Link href={`/app/inventory/new?from=${work.id}`}>Add a similar work</Link>
          </>
        )}
      </p>
      {can("catalogue.publication.write") && !["returned", "archived"].includes(work.status) && (
        <p>
          Make a <Link href={`/app/catalogue/quick?kind=tear_sheet&id=${work.id}`}>tear sheet</Link> or a <Link href={`/app/catalogue/quick?kind=certificate&id=${work.id}`}>certificate of authenticity</Link>
        </p>
      )}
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
          {work.published_at && !work.images.some((m) => m.open) && <p className="error">Visitors see no picture of this work. Add one, or let everyone see one below.</p>}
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

      {gallery.may_draft_posts && work.published_at && (
        <ActionForm action={startPost.bind(null, "artwork_id", work.id)}>
          <button type="submit" className="button-quiet">
            Write a post about this work
          </button>
        </ActionForm>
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

      {offers && (
        <section className="card stack" aria-labelledby="offers">
          <h2 id="offers">Offers</h2>
          {offers.offers.length > 0 ? <OfferTable offers={offers.offers} onWork /> : <p className="hint">No open offers.</p>}
          {["available", "on_hold", "reserved"].includes(work.status) && (
            <p>
              <Link href={`/app/offers/new?artwork=${work.id}`} className="button button-quiet">
                Add an offer
              </Link>
            </p>
          )}
        </section>
      )}

      <Images kind="artworks" id={work.id} images={work.images} edit={openTo(gallery, "inventory.media.write", openWork)} />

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
              <Link href={`/app/inventory/labels?id=${work.id}`}>Print its label</Link> · <Link href={`/s/${links[0].code}/nfc`}>Write it to an NFC tag</Link>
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

      {edit && work.status !== "archived" && (
        <section className="card stack" aria-labelledby="details">
          <h2 id="details">Details</h2>
          <ActionForm action={saveArtwork.bind(null, work.id)}>
            <input type="hidden" name="version" value={work.version} />
            <ArtworkFields
              work={work}
              artists={artists}
              currency={work.currency}
              draftsOnly={!can("inventory.work.write")}
              canPrice={can("inventory.price.write")}
              canCost={can("inventory.cost.read")}
            />
            <button type="submit">Save changes</button>
          </ActionForm>
        </section>
      )}

      {!edit && (
        <section className="card stack" aria-labelledby="details">
          <h2 id="details">Details</h2>
          <dl className="facts">
            {(
              [
                ["Medium", work.medium],
                ["Style", work.style && STYLES[work.style]],
                ["Subject", work.subject && SUBJECTS[work.subject]],
                ["Size", sizeText(work.height_mm, work.width_mm, work.depth_mm)],
                ["Framed", sizeText(work.framed_height_mm, work.framed_width_mm, work.framed_depth_mm)],
                ["Price", work.retail_price_minor != null && money(work.retail_price_minor, work.currency)],
                ["Price on the public page", cap(work.price_visibility)],
                ["Ownership", cap(work.ownership)],
                ["Provenance", work.provenance],
                ["Exhibition history", work.exhibition_history],
                ["About the work", work.about],
              ] as const
            ).map(
              ([name, value]) =>
                value && (
                  <Fragment key={name}>
                    <dt>{name}</dt>
                    <dd className="lines">{value}</dd>
                  </Fragment>
                ),
            )}
          </dl>
        </section>
      )}

      {can("inventory.work.write") && <RecordFiles tenant={gallery.id} record="artwork" id={work.id} edit={work.status !== "archived"} />}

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
