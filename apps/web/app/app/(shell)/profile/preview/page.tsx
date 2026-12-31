import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GalleryHead, Overview, Visit, type Gallery } from "../../../../(public)/g/[slug]/gallery";
import { apiIfAllowed, getContext } from "../../../../../lib/console";

export const metadata: Metadata = { title: "Preview · Gallery OS" };

/** S-MKT-04 "Preview equals the published page": the same data and the same components as /g/{slug}. */
export default async function PreviewPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("presence.profile.write")) redirect("/app");
  const profile = await apiIfAllowed<Gallery>("/v1/gallery-profile/preview", { tenant: gallery.id });
  if (!profile) redirect("/app/profile");
  return (
    <>
      <p className="banner" role="status">
        This is how your public page will look. <Link href="/app/profile">Back to editing</Link>
      </p>
      <div className="public">
        <GalleryHead gallery={profile} />
        <Overview gallery={profile} />
        <Visit gallery={profile} />
      </div>
    </>
  );
}
