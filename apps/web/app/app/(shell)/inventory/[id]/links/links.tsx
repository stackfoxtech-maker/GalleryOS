import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ABOUT, ROLES, seenBy, siteOf, type About, type PublicLink } from "../../../../../../lib/links";
import { MediaLink } from "../../../../../media-link";
import { ActionForm } from "../../../../action-form";
import { openTo } from "../../drafts";
import { addLink, moveLink, permitLink, removeLink, saveLink } from "./actions";
import { LinkFields, type Cover, type Saved } from "./fields";
import { FileUpload } from "./file-upload";

type Item = PublicLink & Saved & { language: "en" | "hi" | null; consent_withdrawn_at: string | null; health: "ok" | "broken" | "removed"; fail_count: number; added_by: string | null };

/** S-LNK-01: every video, post, article and voice note about a work, an artist or a show, and where each may appear. */
export async function Links({ kind, params }: { kind: About; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const at = ABOUT[kind];
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  let data: { about: { title: string; public: boolean; draft: boolean }; links: Item[]; images: Cover[]; uploads: boolean };
  try {
    data = await api(`/v1/${kind}/${encodeURIComponent(id)}/links`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const { about, links, images, uploads } = data;
  const edit = openTo(gallery, "inventory.link.write", { status: about.draft ? "draft" : "", public: about.public });
  const where = (l: Item) =>
    l.consent_withdrawn_at ? "Permission withdrawn: nobody outside the gallery sees it" : l.health !== "ok" ? `Hidden: it ${l.health === "removed" ? "is gone from" : "does not open at"} ${siteOf(l)}` : seenBy(kind)[l.visibility];
  return (
    <>
      <p className="hint">
        <Link href={at.page}>{at.list}</Link> · <Link href={`${at.page}/${id}`}>{about.title}</Link>
      </p>
      <h1>Videos and links</h1>
      <p>
        Visitors see these in this order {at.where}
        {!about.public && `, ${at.when}`}.
      </p>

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
                  <ActionForm action={moveLink.bind(null, kind, id, l.id)} className="row-actions">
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
                <ActionForm action={permitLink.bind(null, kind, id, l.id, Boolean(l.consent_withdrawn_at))}>
                  <button type="submit" className="button-quiet">
                    {l.consent_withdrawn_at ? "Permit again" : "Withdraw permission"}
                    <span className="visually-hidden"> {l.title}</span>
                  </button>
                </ActionForm>
                <ActionForm action={removeLink.bind(null, kind, id, l.id)}>
                  <button type="submit" className="button-quiet">
                    Remove<span className="visually-hidden"> {l.title}</span>
                  </button>
                </ActionForm>
              </div>
              <details>
                <summary>Change</summary>
                <ActionForm action={saveLink.bind(null, kind, id, l.id)}>
                  <LinkFields kind={kind} at={l.id} link={l} covers={images} file={l.url === null} />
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
            <ActionForm action={addLink.bind(null, kind, id)}>
              <div className="field">
                <label htmlFor="url">Address</label>
                <input id="url" name="url" inputMode="url" maxLength={2000} placeholder="https://" required />
              </div>
              <LinkFields kind={kind} at="new" covers={images} />
              <button type="submit">Add</button>
            </ActionForm>
          </section>
          <section className="card stack" aria-labelledby="upload">
            <h2 id="upload">Upload your own</h2>
            {uploads ? <FileUpload kind={kind} id={id} covers={images} /> : <p className="hint">Files cannot be uploaded yet. Paste an address instead.</p>}
          </section>
        </>
      )}
    </>
  );
}
