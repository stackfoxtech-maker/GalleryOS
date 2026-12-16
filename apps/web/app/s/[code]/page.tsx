import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

interface Story {
  code: string;
  gallery: { name: string };
  target: { type: "artwork" | "artist" | "show" | "gallery"; id: string };
}

interface Props {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ src?: string }>;
}

export const metadata: Metadata = { robots: { index: false } };

/**
 * S-PUB-18: what a visitor sees after scanning a wall label or tapping a tag. Every open is recorded,
 * so nothing here is cached.
 * shortcut: shows only the gallery until public artwork, artist and show pages exist; then render the
 * target's story (bible §20.8) here.
 */
export default async function StoryPage({ params, searchParams }: Props) {
  const [{ code }, { src }, requestHeaders] = await Promise.all([params, searchParams, headers()]);
  const query = src ? `?src=${encodeURIComponent(src)}` : "";
  const res = await fetch(`${process.env.API_URL}/v1/story/${encodeURIComponent(code)}${query}`, {
    cache: "no-store",
    headers: { "user-agent": requestHeaders.get("user-agent") ?? "" },
  });
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`story ${code}: API returned ${res.status}`);
  const story = (await res.json()) as Story;

  return (
    <main>
      <p>{story.gallery.name}</p>
      <h1>Thank you for scanning</h1>
      <p>The full story of this {story.target.type} will appear here soon.</p>
    </main>
  );
}
