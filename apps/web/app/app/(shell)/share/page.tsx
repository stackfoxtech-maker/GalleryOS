import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CHANNELS } from "../../../../lib/channels";
import { ApiError, api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { when } from "../inbox/enquiry";
import { addShareLink } from "./actions";

export const metadata: Metadata = { title: "Links to share · Gallery OS" };

interface ShareLink {
  code: string;
  url: string;
  channel: string | null;
  placement: string | null;
  opens: number;
  last_opened: string | null;
}
/** Where each kind of record is read, what it is called there, and its console page. */
const TARGETS = {
  artwork: { api: "/v1/artworks/", name: "title", page: "/app/inventory/" },
  artist: { api: "/v1/artists/", name: "name", page: "/app/artists/" },
  show: { api: "/v1/exhibitions/", name: "title", page: "/app/shows/" },
} as const;
const OTHERS: Record<string, string> = { wall: "Wall label", storage: "Label in storage" };
const placed = (l: ShareLink) => [CHANNELS[l.channel ?? ""]?.label ?? OTHERS[l.channel ?? ""] ?? "No place given", l.placement !== "label" && l.placement?.replaceAll("-", " ")].filter(Boolean).join(": ");

/** SOC-010, LST-022: a link and QR code for each place it is put, and how often each was opened. */
export default async function SharePage({ searchParams }: { searchParams: Promise<{ type?: string; id?: string; code?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const { type = "gallery", id = "", code } = await searchParams;
  const tenant = { tenant: gallery.id };
  const load = async () => {
    try {
      if (type === "gallery") return { ...(await api<{ id: string; name: string }>("/v1/gallery-profile", tenant)), page: "/app/profile" };
      if (!Object.hasOwn(TARGETS, type)) notFound();
      const target = TARGETS[type as keyof typeof TARGETS];
      const record = await api<Record<string, string>>(target.api + encodeURIComponent(id), tenant);
      return { id: record.id!, name: record[target.name]!, page: target.page + record.id };
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      if (e instanceof ApiError && e.status === 403) redirect("/app");
      throw e;
    }
  };
  const record = await load();
  const links = await api<ShareLink[]>(`/v1/short-links?${new URLSearchParams({ target_type: type, target_id: record.id })}`, tenant);
  const chosen = links.find((l) => l.code === code);
  const qr = chosen ? await api<string>(`/v1/short-links/${chosen.code}/qr.svg`, tenant) : null;
  const here = (extra: Record<string, string> = {}) => `/app/share?${new URLSearchParams({ type, ...(id && { id }), ...extra })}`;

  return (
    <>
      <p className="hint">
        <Link href={record.page}>{record.name}</Link>
      </p>
      <h1>Links to share</h1>
      <p>Make one link for each place you put it, and see which place brings visitors. Each has a QR code. A link never changes, so it is safe to print.</p>
      {chosen && qr && (
        <section className="card stack" aria-labelledby="qr">
          <h2 id="qr">{placed(chosen)}</h2>
          <div className="qr" role="img" aria-label={`QR code for ${chosen.url}`} dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="row-actions">
            <a href={`data:image/svg+xml,${encodeURIComponent(qr)}`} download={`qr-${chosen.code}.svg`}>
              Download the QR code
            </a>
            <Link href={here()}>Close</Link>
          </p>
          <p className="hint">The file is a drawing: it stays sharp at any size. Print it at least 2 cm wide.</p>
        </section>
      )}
      {links.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Where</th>
              <th scope="col">Link</th>
              <th scope="col">Opened</th>
              <th scope="col">Last time</th>
            </tr>
          </thead>
          <tbody>
            {links.map((l) => (
              <tr key={l.code}>
                <td>{placed(l)}</td>
                <td>
                  <span className="code">{l.url}</span>
                  <br />
                  <Link href={here({ code: l.code })}>
                    QR code<span className="visually-hidden"> for {placed(l)}</span>
                  </Link>
                </td>
                <td data-label="Opened: ">{l.opens.toLocaleString("en-IN")}</td>
                <td data-label="Last time: ">{l.last_opened ? when(l.last_opened) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">No links yet.</p>
      )}
      {gallery.permissions.includes("inventory.link.write") && (
        <section className="card" aria-labelledby="new">
          <h2 id="new">New link</h2>
          <ActionForm action={addShareLink.bind(null, type, record.id)}>
            <div className="field">
              <label htmlFor="channel">Where will you put it?</label>
              <select id="channel" name="channel">
                {Object.entries(CHANNELS).map(([value, c]) => (
                  <option key={value} value={value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="name">Name (optional)</label>
              <input id="name" name="name" maxLength={40} placeholder="bio" aria-describedby="name-hint" />
              <p id="name-hint" className="hint">
                To tell two apart, such as bio and Diwali post. English letters and digits.
              </p>
            </div>
            <button type="submit">Make the link</button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
