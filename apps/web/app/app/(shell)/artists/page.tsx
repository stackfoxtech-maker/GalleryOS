import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { createArtist } from "../inventory/actions";
import { ArtistFields } from "./artist-fields";

export const metadata: Metadata = { title: "Artists · Gallery OS" };

/**
 * S-ART-01 artists list.
 * shortcut: no representation status, agreements or balances yet; they come with consignments and finance.
 */
export default async function ArtistsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const { q } = await searchParams;
  const artists = await api<{ id: string; name: string; birth_year: number | null; works: number }[]>(
    `/v1/artists${q ? `?${new URLSearchParams({ q })}` : ""}`,
    { tenant: gallery.id },
  );

  return (
    <>
      <h1>Artists</h1>
      <form className="filters" role="search">
        <label htmlFor="q" className="visually-hidden">
          Search artists
        </label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder="Artist name" />
        <button type="submit" className="button-quiet">
          Search
        </button>
      </form>
      {artists.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Artist</th>
              <th scope="col">Works</th>
            </tr>
          </thead>
          <tbody>
            {artists.map((a) => (
              <tr key={a.id}>
                <td>
                  <Link href={`/app/artists/${a.id}`}>{a.name}</Link>
                  {a.birth_year && <span className="hint"> · b. {a.birth_year}</span>}
                </td>
                <td>{a.works}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">{q ? "No artists match." : "No artists yet."}</p>
      )}
      {gallery.permissions.includes("inventory.work.write") && (
        <details className="card" open={artists.length === 0 && !q}>
          <summary>
            <strong>Add an artist</strong>
          </summary>
          <ActionForm action={createArtist}>
            <ArtistFields />
            <button type="submit">Add artist</button>
          </ActionForm>
        </details>
      )}
    </>
  );
}
