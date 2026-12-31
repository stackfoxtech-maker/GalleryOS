import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { saveArtist } from "../../inventory/actions";
import { STATUS_LABELS } from "../../inventory/artwork-fields";
import { ArtistFields } from "../artist-fields";

export const metadata: Metadata = { title: "Artist · Gallery OS" };

interface Artist {
  id: string;
  name: string;
  birth_year: number | null;
  bio: string | null;
  works: { id: string; inventory_no: string; title: string; year_made: number | null; status: string; published_at: string | null; no_agreement: boolean }[];
}

/** S-ART-02 artist record. shortcut: works and profile only; statements, shows and press come later. */
export default async function ArtistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  let artist: Artist;
  try {
    artist = await api(`/v1/artists/${encodeURIComponent(id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }

  return (
    <>
      <p className="hint">
        <Link href="/app/artists">Artists</Link>
      </p>
      <h1>{artist.name}</h1>
      <section className="stack" aria-labelledby="works">
        <h2 id="works">Works</h2>
        {artist.works.length ? (
          <ul>
            {artist.works.map((w) => (
              <li key={w.id}>
                <Link href={`/app/inventory/${w.id}`}>{w.title}</Link>
                <span className="hint">
                  {w.year_made && `, ${w.year_made}`} · {w.inventory_no} · {STATUS_LABELS[w.status]}
                  {w.published_at && " · Public"}
                </span>
                {w.no_agreement && <span className="error"> Consigned without a signed agreement</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">No works yet.</p>
        )}
        <p className="row-actions">
          {gallery.permissions.includes("inventory.work.write") && <Link href="/app/inventory/new">Add a work</Link>}
          {gallery.permissions.includes("consignment.agreement.write") && <Link href={`/app/consignments/new?artist=${artist.id}`}>New consignment agreement</Link>}
        </p>
      </section>
      {gallery.permissions.includes("inventory.work.write") && (
        <section className="card stack" aria-labelledby="profile">
          <h2 id="profile">Profile</h2>
          <ActionForm action={saveArtist.bind(null, artist.id)}>
            <ArtistFields artist={artist} />
            <button type="submit">Save</button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
