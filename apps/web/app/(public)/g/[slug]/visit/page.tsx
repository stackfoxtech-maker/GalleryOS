import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ACCESS_COOKIE, sessionEmail } from "../../../../../lib/auth";
import { EnquiryForm } from "../../../artwork/[slug]/enquiry-form";
import { loadGallery, Visit } from "../gallery";

export const metadata: Metadata = { title: "Visit" };

export default async function VisitPage({ params }: { params: Promise<{ slug: string }> }) {
  const gallery = await loadGallery((await params).slug);
  if (!gallery) notFound();
  return (
    <>
      <Visit gallery={gallery} />
      {gallery.claimed && (
        <section aria-labelledby="message" className="measure">
          <h2 id="message">Write to {gallery.name}</h2>
          <EnquiryForm about={{ gallery: gallery.slug }} gallery={gallery.name} signedInAs={sessionEmail((await cookies()).get(ACCESS_COOKIE)?.value)} />
        </section>
      )}
    </>
  );
}
