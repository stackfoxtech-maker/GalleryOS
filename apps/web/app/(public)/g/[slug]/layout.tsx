import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ReportLink } from "../../report-link";
import { GalleryHead, loadGallery } from "./gallery";
import { Tabs } from "./tabs";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = await loadGallery((await params).slug);
  if (!g) return { title: "Not found · Gallery OS", robots: { index: false } };
  const name = [g.name, g.city].filter(Boolean).join(", ");
  return {
    title: { absolute: name, template: `%s · ${name}` },
    description: g.about?.slice(0, 200) ?? `${name} on Gallery OS`,
    openGraph: { title: name, type: "website", images: g.cover.large ? [{ url: g.cover.large, alt: g.cover.alt ?? name }] : [] },
  };
}

/** S-PUB-05 gallery profile. A suspended gallery is a 404: the API does not list it. */
export default async function GalleryLayout({ params, children }: Props & { children: ReactNode }) {
  const gallery = await loadGallery((await params).slug);
  if (!gallery) notFound();
  const tabs: [string, string][] = gallery.claimed
    ? [
        ["", "Overview"],
        ["/works", "Works"],
        ["/artists", "Artists"],
        ["/shows", "Shows"],
        ["/posts", "Posts"],
        ["/visit", "Visit"],
      ]
    : [];
  return (
    <main id="main" className="public" tabIndex={-1}>
      <GalleryHead gallery={gallery} />
      {tabs.length > 0 && <Tabs base={`/g/${gallery.slug}`} tabs={tabs} />}
      {children}
      <p>
        <ReportLink type="gallery" target={gallery.slug} />
      </p>
    </main>
  );
}
