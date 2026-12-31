import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ACCESS_COOKIE, sessionEmail } from "../../../../../lib/auth";
import { publicApi } from "../../../../../lib/public";
import { EnquiryForm } from "../../../artwork/[slug]/enquiry-form";
import { loadGallery, Visit } from "../gallery";

export const metadata: Metadata = { title: "Visit" };

export default async function VisitPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ artist?: string }> }) {
  const [gallery, { artist }] = await Promise.all([params.then((p) => loadGallery(p.slug)), searchParams]);
  if (!gallery) notFound();
  // From an artist's page with nothing for sale.
  const about = typeof artist === "string" ? await publicApi<{ name: string }>(`/artists/${encodeURIComponent(artist)}`) : null;
  return (
    <>
      <Visit gallery={gallery} />
      {gallery.claimed && (
        <section aria-labelledby="message" className="measure">
          <h2 id="message">Write to {gallery.name}</h2>
          <EnquiryForm about={{ gallery: gallery.slug }} gallery={gallery.name} message={about ? `Please tell me when a work by ${about.name} is available.` : undefined} signedInAs={sessionEmail((await cookies()).get(ACCESS_COOKIE)?.value)} />
        </section>
      )}
    </>
  );
}
