import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { CHANNELS, tagged } from "../../../lib/channels";
import { StoryView, type Story } from "./story";

interface Props {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ src?: string; e?: string; c?: string; lang?: string }>;
}

export const metadata: Metadata = { robots: { index: false } };

/**
 * S-PUB-18: what a visitor sees after scanning a wall label or tapping a tag. Every open is recorded,
 * so nothing here is cached.
 * A published work tells its story; anything else shows only the gallery and how to reach it (S-INV-08).
 * A link that was pressed on a screen, or that leads to an artist, a show or the gallery, goes on to the public page.
 */
export default async function StoryPage({ params, searchParams }: Props) {
  const [{ code }, { src, e, c, lang }, requestHeaders] = await Promise.all([params, searchParams, headers()]);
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
  if (story.page && !story.tag && (story.target.type !== "artwork" || CHANNELS[story.channel ?? ""]?.online)) redirect(tagged(story.page, story));
  // A label printed in Hindi opens in Hindi; otherwise the phone's own language decides.
  return <StoryView story={story} first={/^hi\b/i.test(lang ?? requestHeaders.get("accept-language") ?? "") ? "hi" : "en"} />;
}
