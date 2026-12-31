import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { Images } from "../../inventory/[id]/images";
import { day } from "../../invoices/invoice";
import { startPost } from "../../posts/actions";
import { act, addWork, changeWork, saveShow } from "../actions";
import { STATES, type Show } from "../show";

export const metadata: Metadata = { title: "Show · Gallery OS" };
type Found = { id: string; title: string; artist: string; inventory_no: string; thumb: string | null };

/**
 * S-EXH-02 in R1: details, works checklist and public page.
 * shortcut: no stages, tasks, budget, loans, press plan or guests; they are R2.
 */
export default async function ShowPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string }> }) {
  const [{ id }, { q = "" }] = await Promise.all([params, searchParams]);
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const tenant = { tenant: gallery.id };
  let show: Show;
  try {
    show = await api(`/v1/exhibitions/${encodeURIComponent(id)}`, tenant);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const live = show.state !== "cancelled";
  const edit = show.may.edit && live;
  const found = edit && q ? (await api<{ works: Found[] }>(`/v1/artworks?${new URLSearchParams({ q: q.slice(0, 100) })}`, tenant)).works.slice(0, 10) : [];
  const address = `/show/${show.slug}`;

  return (
    <>
      <p className="hint">
        <Link href="/app/shows">Shows</Link>
      </p>
      <h1>{show.title}</h1>
      <p className="hint">
        {day(show.starts_on)} to {day(show.ends_on)} · {STATES[show.state]}
        {live && !show.published && " · Not public"}
        {show.published && show.gallery_public && (
          <>
            {" "}
            · Public at <Link href={address}>{address}</Link>
          </>
        )}
      </p>

      {live && show.may.publish && (
        <section className="card stack" aria-labelledby="publishing">
          <h2 id="publishing">Public page</h2>
          {!show.gallery_public && (
            <p className="banner banner-warn">
              Visitors see your shows once your gallery&apos;s <Link href="/app/profile">public profile</Link> is published.
            </p>
          )}
          {show.published ? (
            <ActionForm action={act.bind(null, show.id, "unpublish")}>
              <button type="submit" className="button-quiet">
                Take off the public site
              </button>
            </ActionForm>
          ) : (
            <>
              <p>The page appears at once. Its works appear on {day(show.preview_on ?? show.starts_on)}.</p>
              <ActionForm action={act.bind(null, show.id, "publish")}>
                <button type="submit">Publish</button>
              </ActionForm>
            </>
          )}
        </section>
      )}

      {live && show.published && gallery.may_draft_posts && (
        <ActionForm action={startPost.bind(null, "show_id", show.id)}>
          <button type="submit" className="button-quiet">
            Write a post about this show
          </button>
        </ActionForm>
      )}

      {show.published && (
        <p>
          <Link href={`/app/share?type=show&id=${show.id}`}>Links and QR codes to share</Link>
        </p>
      )}

      <section className="card stack" aria-labelledby="works">
        <h2 id="works">Works ({show.works.length})</h2>
        {show.works.length > 0 && gallery.permissions.includes("catalogue.publication.write") && (
          <p>
            Make a <Link href={`/app/catalogue/quick?kind=checklist&show=${show.id}`}>checklist</Link> or a <Link href={`/app/catalogue/quick?kind=price_list&show=${show.id}`}>price list</Link> of these works
          </p>
        )}
        {show.works.length > 0 && ["inventory.link.write", "inventory.location.write"].some((key) => gallery.permissions.includes(key)) && (
          <p>
            Print the <Link href={`/app/inventory/labels?show=${show.id}`}>wall labels</Link>
          </p>
        )}
        {show.works.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th scope="col">
                  <span className="visually-hidden">Picture</span>
                </th>
                <th scope="col">Work</th>
                <th scope="col">To check</th>
                {edit && <th scope="col">Change</th>}
              </tr>
            </thead>
            <tbody>
              {show.works.map((w, i) => (
                <tr key={w.edition_id}>
                  <td className="thumb-cell">{w.thumb && <img src={w.thumb} alt="" className="thumb" />}</td>
                  <td>
                    <Link href={`/app/inventory/${w.artwork_id}`}>{w.title}</Link>
                    <br />
                    <span className="hint">
                      {w.artist} · {w.inventory_no}
                      {(w.edition_size > 1 || w.kind !== "numbered") && ` · ${w.kind === "numbered" ? `Copy ${w.copy_no} of ${w.edition_size}` : `${w.kind.toUpperCase()} ${w.copy_no}`}`}
                      {w.sold && " · Sold"}
                    </span>
                  </td>
                  <td>
                    {w.warnings.map((t) => (
                      <span key={t} className="lines">
                        {t}
                        <br />
                      </span>
                    ))}
                  </td>
                  {edit && (
                    <td>
                      <ActionForm action={changeWork.bind(null, show.id, w.edition_id)} className="inline">
                        {(["up", "down", "remove"] as const)
                          .filter((d) => (d === "up" ? i > 0 : d !== "down" || i < show.works.length - 1))
                          .map((d) => (
                            <button key={d} type="submit" name="do" value={d} className="button-quiet">
                              {{ up: "Up", down: "Down", remove: "Remove" }[d]}
                              <span className="visually-hidden"> {w.title}</span>
                            </button>
                          ))}
                      </ActionForm>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="hint">No works yet.</p>
        )}
        {edit && (
          <>
            <h3>Add works</h3>
            <form className="filters" role="search" action={`/app/shows/${show.id}#works`}>
              <label htmlFor="q" className="visually-hidden">
                Search your inventory
              </label>
              <input id="q" name="q" type="search" defaultValue={q} placeholder="Title, artist or number" maxLength={100} />
              <button type="submit" className="button-quiet">
                Search
              </button>
            </form>
            {q && !found.length && <p>No works match.</p>}
            {found.length > 0 && (
              <ul className="plain-list">
                {found.map((w) => (
                  <li key={w.id}>
                    <ActionForm action={addWork.bind(null, show.id, w.id)} className="inline">
                      <span>
                        {w.title} <span className="hint">{`${w.artist} · ${w.inventory_no}`}</span>
                      </span>{" "}
                      <label>
                        Copy <input name="copy" defaultValue="1" size={5} maxLength={9} aria-label={`Copy of ${w.title}`} />
                      </label>{" "}
                      <button type="submit" className="button-quiet">
                        Add<span className="visually-hidden"> {w.title}</span>
                      </button>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
            <p className="hint">For an edition, give the copy that hangs in the show: 3, or AP-1 for a proof.</p>
          </>
        )}
      </section>

      {edit && (
        <section className="card stack" aria-labelledby="details">
          <h2 id="details">Details</h2>
          <ActionForm action={saveShow.bind(null, show.id)}>
            <input type="hidden" name="version" value={show.version} />
            <div className="field">
              <label htmlFor="title">Title</label>
              <input id="title" name="title" defaultValue={show.title} maxLength={200} required />
            </div>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="starts_on">First day</label>
                <input id="starts_on" name="starts_on" type="date" defaultValue={show.starts_on} required />
              </div>
              <div className="field">
                <label htmlFor="ends_on">Last day</label>
                <input id="ends_on" name="ends_on" type="date" defaultValue={show.ends_on} required />
              </div>
            </div>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="preview_on">Show the works online from (optional)</label>
                <input id="preview_on" name="preview_on" type="date" defaultValue={show.preview_on ?? ""} aria-describedby="preview-hint" />
                <p id="preview-hint" className="hint">
                  Without a day, from the first day.
                </p>
              </div>
              <div className="field">
                <label htmlFor="opening_at">Opening evening (optional)</label>
                <input id="opening_at" name="opening_at" type="datetime-local" defaultValue={show.opening_at ?? ""} />
              </div>
            </div>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="curator">Curator</label>
                <input id="curator" name="curator" defaultValue={show.curator ?? ""} maxLength={200} />
              </div>
              <div className="field">
                <label htmlFor="place_id">Where</label>
                <select id="place_id" name="place_id" defaultValue={show.places.some((p) => p.id === show.place_id) ? show.place_id! : ""}>
                  {show.places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {[p.name ?? gallery.name, p.city].filter(Boolean).join(", ")}
                    </option>
                  ))}
                  <option value="">Somewhere else (below)</option>
                </select>
              </div>
            </div>
            <details open={!show.place_id} className="field">
              <summary>Somewhere else</summary>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="venue_name">Name of the place</label>
                  <input id="venue_name" name="venue_name" defaultValue={show.venue_name ?? ""} maxLength={200} />
                </div>
                <div className="field">
                  <label htmlFor="venue_address">Address</label>
                  <input id="venue_address" name="venue_address" defaultValue={show.venue_address ?? ""} maxLength={500} />
                </div>
                <div className="field">
                  <label htmlFor="venue_city">City</label>
                  <input id="venue_city" name="venue_city" defaultValue={show.venue_city ?? ""} maxLength={80} />
                </div>
                <div className="field">
                  <label htmlFor="venue_timezone">Time zone</label>
                  <input id="venue_timezone" name="venue_timezone" defaultValue={show.venue_timezone} maxLength={60} />
                </div>
              </div>
            </details>
            <div className="field">
              <label htmlFor="statement">Curator&apos;s statement</label>
              <textarea id="statement" name="statement" rows={10} defaultValue={show.statement ?? ""} maxLength={10000} />
            </div>
            <div className="field">
              <label htmlFor="credits">Credits and thanks</label>
              <textarea id="credits" name="credits" rows={3} defaultValue={show.credits ?? ""} maxLength={2000} />
            </div>
            <button type="submit">Save changes</button>
          </ActionForm>
        </section>
      )}

      <p>
        <Link href={`/app/shows/${show.id}/links`}>Videos and links</Link>: films, talks, posts and press, for the public page
      </p>
      <Images kind="exhibitions" id={show.id} images={show.images} edit={live && gallery.permissions.includes("inventory.media.write")} />

      {edit && (
        <section className="card stack" aria-labelledby="cancel">
          <h2 id="cancel">Cancel the show</h2>
          <p>Takes its page off the public site. This cannot be undone. Holds on its works stay; release them under Holds.</p>
          <ActionForm action={act.bind(null, show.id, "cancel")}>
            <button type="submit" className="button-quiet">
              Cancel this show
            </button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
