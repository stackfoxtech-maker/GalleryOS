import { notFound } from "next/navigation";
import { GalleryJsonLd, loadGallery, Overview, Visit } from "./gallery";

export default async function GalleryPage({ params }: { params: Promise<{ slug: string }> }) {
  const gallery = await loadGallery((await params).slug);
  if (!gallery) notFound();
  return (
    <>
      <GalleryJsonLd gallery={gallery} />
      <Overview gallery={gallery} />
      <Visit gallery={gallery} />
    </>
  );
}
