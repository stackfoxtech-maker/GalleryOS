import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

interface Story {
  code: string;
  gallery: { name: string };
  target: { type: "artwork" | "artist" | "show" | "gallery"; id: string };
  tag?: { verdict: Verdict };
}

type Verdict = "genuine" | "replayed" | "retired" | "unregistered" | "invalid";

// The bible (§16.8) requires saying that a tag proves the tag, not the artwork.
const VERDICTS: Record<Verdict, string> = {
  genuine: "Genuine tag. The gallery's server checked this tap. It confirms the tag, not the artwork itself.",
  replayed: "This tap was already checked. Tap the tag again to check it.",
  retired: "The gallery has retired this tag. Ask the gallery before relying on it.",
  unregistered: "This tag is not registered with the gallery. It may be a copy.",
  invalid: "This tag failed the gallery's check. It may be a copy.",
};

interface Props {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ src?: string; e?: string; c?: string }>;
}

export const metadata: Metadata = { robots: { index: false } };

/**
 * S-PUB-18: what a visitor sees after scanning a wall label or tapping a tag. Every open is recorded,
 * so nothing here is cached.
 * shortcut: shows only the gallery until public artwork, artist and show pages exist; then render the
 * target's story (bible §20.8) here.
 */
export default async function StoryPage({ params, searchParams }: Props) {
  const [{ code }, { src, e, c }, requestHeaders] = await Promise.all([params, searchParams, headers()]);
  // e and c are what a secure tag adds on each tap; the API checks them.
  const forwarded = Object.entries({ src, e, c }).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  const query = forwarded.length ? `?${new URLSearchParams(forwarded)}` : "";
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
      {story.tag && <p role="status">{VERDICTS[story.tag.verdict]}</p>}
      <h1>Thank you for scanning</h1>
      <p>The full story of this {story.target.type} will appear here soon.</p>
    </main>
  );
}
