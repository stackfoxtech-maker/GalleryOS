import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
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
 * shortcut: artist and show codes show the gallery; their own stories come when links can belong to them.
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
  // A label printed in Hindi opens in Hindi; otherwise the phone's own language decides.
  return <StoryView story={(await res.json()) as Story} first={/^hi\b/i.test(lang ?? requestHeaders.get("accept-language") ?? "") ? "hi" : "en"} />;
}
