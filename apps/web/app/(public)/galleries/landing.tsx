import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { pageOf, publicApi } from "../../../lib/public";
import { address, count, type Query } from "../browse";
import { GalleryList, type GalleryItem } from "../gallery-card";
import { Pages } from "../work-card";

interface Landing {
  city: string;
  specialism: string | null;
  galleries: GalleryItem[];
  total: number;
  more: boolean;
}
export type LandingProps = { params: Promise<{ city: string; specialism?: string }>; searchParams: Promise<Query> };

const load = cache((city: string, specialism: string, page: number) => publicApi<Landing>(address(`/landing/${encodeURIComponent(city)}`, { ...(specialism && { specialism }), page: String(page) })));
const heading = (l: Landing) => (l.specialism ? `${l.specialism[0]!.toUpperCase()}${l.specialism.slice(1)} galleries in ${l.city}` : `Art galleries in ${l.city}`);

export async function landingMetadata({ params, searchParams }: LandingProps): Promise<Metadata> {
  const { city, specialism = "" } = await params;
  const found = await load(city, specialism, pageOf((await searchParams).page));
  if (!found) return { title: "Not found · Gallery OS", robots: { index: false } };
  return { title: `${heading(found)} · Gallery OS`, description: `${count(found.total, "gallery", "galleries")} with opening hours and works.` };
}

/** §11.4 a city's page or a specialism in a city; the API answers 404 with fewer than 3 galleries. */
export async function LandingPage({ params, searchParams }: LandingProps) {
  const { city, specialism = "" } = await params;
  const page = pageOf((await searchParams).page);
  const found = await load(city, specialism, page);
  if (!found) notFound();
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1>{heading(found)}</h1>
      <p>
        {count(found.total, "gallery", "galleries")}. <Link href={address("/galleries", { city: found.city, ...(found.specialism && { specialism: found.specialism }) })}>Filter this list</Link>
      </p>
      <GalleryList galleries={found.galleries} />
      <Pages page={page} more={found.more} href={`/galleries/${city}${specialism && `/${specialism}`}`} />
    </main>
  );
}
