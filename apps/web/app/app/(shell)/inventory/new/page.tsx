import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import type { ArtistOption } from "../artist-picker";
import type { Artwork } from "../artwork-fields";
import { NewWork } from "./new-work";

export const metadata: Metadata = { title: "Add work · Gallery OS" };

/** S-INV-03 add a work. */
export default async function NewArtworkPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { user, gallery } = await getContext();
  if (!gallery?.may_draft_works) redirect("/app/inventory");
  const { from } = await searchParams;
  // "Add a similar work": everything but the number, the story of this one object and its sale.
  const like = from
    ? await api<Artwork>(`/v1/artworks/${encodeURIComponent(from)}`, { tenant: gallery.id }).catch((e) => (e instanceof ApiError && e.status < 500 ? null : Promise.reject(e)))
    : null;
  const [artists, settings] = await Promise.all([
    api<ArtistOption[]>("/v1/artists", { tenant: gallery.id }),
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
      <NewWork
        key={like?.id}
        tenant={gallery.id}
        user={user.id}
        work={like ? { ...like, inventory_no: "", status: "available", provenance: null, exhibition_history: null, history_public: false } : undefined}
        artists={artists.map(({ id, name, birth_year }) => ({ id, name, birth_year }))}
        currency={settings?.gallery.currency ?? "INR"}
        draftsOnly={!gallery.permissions.includes("inventory.work.write")}
        canPrice={gallery.permissions.includes("inventory.price.write")}
        canCost={gallery.permissions.includes("inventory.cost.read")}
        canPublish={gallery.permissions.includes("inventory.work.publish")}
      />
    </>
  );
}
