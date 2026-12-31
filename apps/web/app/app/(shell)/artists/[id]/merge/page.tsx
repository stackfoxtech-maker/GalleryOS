import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import { mergeArtists } from "../../../inventory/actions";
import { type Artist, life } from "../../artist";

export const metadata: Metadata = { title: "Merge artists · Gallery OS" };

/** S-ART-01: one artist entered twice becomes one record. */
export default async function MergePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ with?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.write")) redirect("/app");
  const [{ id }, { with: from }] = await Promise.all([params, searchParams]);
  const tenant = { tenant: gallery.id };
  const load = async () => {
    try {
      return await Promise.all([
        api<Artist>(`/v1/artists/${encodeURIComponent(id)}`, tenant),
        from ? api<Artist>(`/v1/artists/${encodeURIComponent(from)}`, tenant) : null,
        from ? [] : api<Pick<Artist, "id" | "name" | "birth_year" | "death_year">[]>("/v1/artists", tenant),
      ]);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      throw e;
    }
  };
  const [artist, other, artists] = await load();
  if (other?.id === artist.id) notFound();
  const papers = (a: Artist) => a.agreements?.length ?? 0;
  const first = other && (papers(other) - papers(artist) || other.works.length - artist.works.length) > 0 ? other : artist;

  return (
    <>
      <p className="hint">
        <Link href={`/app/artists/${artist.id}`}>Back to {artist.name}</Link>
      </p>
      <h1>Merge two entries of one artist</h1>
      {other ? (
        <>
          <p>
            Works, pictures, CV, links and files of both end up on the entry you keep. What is empty there is filled in from the other one, and the
            other name stays findable. Printed codes go on working. This cannot be undone.
          </p>
          <ActionForm action={mergeArtists.bind(null, [artist.id, other.id])} className="card">
            <fieldset className="field">
              <legend>Which one do you keep?</legend>
              <div className="choices">
                {[artist, other].map((a) => (
                  <label key={a.id}>
                    <input type="radio" name="keep" value={a.id} defaultChecked={a === first} />{" "}
                    {[a.name, life(a), a.city, `${a.works.length} ${a.works.length === 1 ? "work" : "works"}`, papers(a) > 0 && `${papers(a)} ${papers(a) === 1 ? "agreement" : "agreements"}`].filter(Boolean).join(" · ")}
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit">Merge</button>
          </ActionForm>
        </>
      ) : artists.length > 1 ? (
        <form className="card">
          <div className="field">
            <label htmlFor="with">The other entry of {artist.name}</label>
            <select id="with" name="with" required defaultValue="">
              <option value="" disabled>
                Choose an artist
              </option>
              {artists.filter((a) => a.id !== artist.id).map((a) => (
                <option key={a.id} value={a.id}>
                  {[a.name, life(a)].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </div>
          <button type="submit">Compare</button>
        </form>
      ) : (
        <p>There is no other artist in your list.</p>
      )}
    </>
  );
}
