import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { createArtwork } from "../actions";
import { ArtworkFields, type Artwork } from "../artwork-fields";

export const metadata: Metadata = { title: "Add work · Gallery OS" };

/**
 * S-INV-03 add a work. Images are added on the next screen, once the work exists.
 * shortcut: no autosave, artist type-ahead or offline draft queue yet.
 */
export default async function NewArtworkPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.write")) redirect("/app/inventory");
  const { from } = await searchParams;
  // "Add a similar work": everything but the number, the story of this one object and its sale.
  const like = from
    ? await api<Artwork>(`/v1/artworks/${encodeURIComponent(from)}`, { tenant: gallery.id }).catch((e) => (e instanceof ApiError && e.status < 500 ? null : Promise.reject(e)))
    : null;
  const [artists, settings] = await Promise.all([
    api<{ id: string; name: string }[]>("/v1/artists", { tenant: gallery.id }),
    gallery.permissions.includes("settings.org.write") ? api<{ gallery: { currency: string } }>("/v1/settings", { tenant: gallery.id }) : null,
  ]);

  return (
    <>
      <h1>Add work</h1>
      {like && (
        <p>
          Filled in from <Link href={`/app/inventory/${like.id}`}>{like.title}</Link>. Change what is different; it gets its own number and pictures.
        </p>
      )}
      {artists.length === 0 ? (
        <p className="banner banner-warn">
          Add the artist first: <Link href="/app/artists">Artists</Link>.
        </p>
      ) : (
        <section className="card">
          <ActionForm action={createArtwork}>
            <ArtworkFields
              work={like ? { ...like, inventory_no: "", status: "available", provenance: null, exhibition_history: null, history_public: false } : undefined}
              artists={artists}
              currency={settings?.gallery.currency ?? "INR"}
              canPrice={gallery.permissions.includes("inventory.price.write")}
              canCost={gallery.permissions.includes("inventory.cost.read")}
            />
            <button type="submit">Save and add images</button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
