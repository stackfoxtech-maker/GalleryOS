import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ROLES, VISIBILITIES, siteOf, type PublicLink } from "../../../../../../lib/links";
import { MediaLink } from "../../../../../media-link";
import { ActionForm } from "../../../../action-form";
import { addLink, moveLink, permitLink, removeLink, saveLink } from "./actions";
import { LinkFields, type Cover, type Saved } from "./fields";
import { FileUpload } from "./file-upload";

export const metadata: Metadata = { title: "Videos and links · Gallery OS" };

type Item = PublicLink & Saved & { language: "en" | "hi" | null; consent_withdrawn_at: string | null; health: "ok" | "broken" | "removed"; fail_count: number; added_by: string | null };

/** S-LNK-01: every video, post, article and voice note about a work, and where each may appear. */
export default async function LinksPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  let data: { work: { title: string; published_at: string | null }; links: Item[]; images: Cover[]; uploads: boolean };
  try {
    data = await api(`/v1/artworks/${encodeURIComponent(id)}/links`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const { work, links, images, uploads } = data;
  const edit = gallery.permissions.includes("inventory.link.write");
  const where = (l: Item) =>
    l.consent_withdrawn_at ? "Permission withdrawn: nobody outside the gallery sees it" : l.health !== "ok" ? `Hidden: it ${l.health === "removed" ? "is gone from" : "does not open at"} ${siteOf(l)}` : VISIBILITIES[l.visibility];
  return (
    <>
      <p className="hint">
        <Link href="/app/inventory">Inventory</Link> · <Link href={`/app/inventory/${id}`}>{work.title}</Link>
      </p>
      <h1>Videos and links</h1>
      <p>Visitors see these on the work&apos;s public page and after scanning its label, in this order{!work.published_at && ", once the work is public"}.</p>

      {links.length === 0 && <p className="hint">Nothing yet.</p>}
      {links.map((l, i) => (
        <section key={l.id} className="card stack" aria-label={l.title}>
          <p className="hint">
            {ROLES[l.role]?.label} · {siteOf(l)} · <strong className={l.consent_withdrawn_at || l.health !== "ok" ? "error" : undefined}>{where(l)}</strong>
          </p>
          <div className="media-preview">
            <MediaLink link={l} />
          </div>
          {edit && (
            <>
              <div className="row-actions">
                {links.length > 1 && (
                  <ActionForm action={moveLink.bind(null, id, l.id)} className="row-actions">
                    {i > 0 && (
                      <button type="submit" name="to" value="up" className="button-quiet">
                        Move up<span className="visually-hidden"> {l.title}</span>
                      </button>
                    )}
                    {i < links.length - 1 && (
                      <button type="submit" name="to" value="down" className="button-quiet">
                        Move down<span className="visually-hidden"> {l.title}</span>
                      </button>
                    )}
                  </ActionForm>
                )}
                <ActionForm action={permitLink.bind(null, id, l.id, Boolean(l.consent_withdrawn_at))}>
                  <button type="submit" className="button-quiet">
                    {l.consent_withdrawn_at ? "Permit again" : "Withdraw permission"}
                    <span className="visually-hidden"> {l.title}</span>
                  </button>
                </ActionForm>
                <ActionForm action={removeLink.bind(null, id, l.id)}>
                  <button type="submit" className="button-quiet">
                    Remove<span className="visually-hidden"> {l.title}</span>
                  </button>
                </ActionForm>
              </div>
              <details>
                <summary>Change</summary>
                <ActionForm action={saveLink.bind(null, id, l.id)}>
                  <LinkFields at={l.id} link={l} covers={images} file={l.url === null} />
                  <button type="submit">Save</button>
                </ActionForm>
              </details>
            </>
          )}
        </section>
      ))}

      {edit && (
        <>
          <section className="card stack" aria-labelledby="paste">
            <h2 id="paste">Paste an address</h2>
            <p className="hint">A video, post, podcast, article or 3D model. Everyone in a video needs to have agreed to be shown.</p>
            <ActionForm action={addLink.bind(null, id)}>
              <div className="field">
                <label htmlFor="url">Address</label>
                <input id="url" name="url" inputMode="url" maxLength={2000} placeholder="https://" required />
              </div>
              <LinkFields at="new" covers={images} />
              <button type="submit">Add</button>
            </ActionForm>
          </section>
          <section className="card stack" aria-labelledby="upload">
            <h2 id="upload">Upload your own</h2>
            {uploads ? <FileUpload work={id} covers={images} /> : <p className="hint">Files cannot be uploaded yet. Paste an address instead.</p>}
          </section>
        </>
      )}
    </>
  );
}
