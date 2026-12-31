/** Reads the API as a visitor: null when there is no such page. Prices and suspensions must show at once, so nothing is cached. */
export async function publicApi<T>(path: string): Promise<T | null> {
  const res = await fetch(`${process.env.API_URL}/v1/public${path}`, { cache: "no-store" });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`${path}: API returned ${res.status}`);
  return res.json();
}

/** ?page=3 as a number from 1. */
export const pageOf = (value: string | string[] | undefined) => Math.min(1000, Math.max(1, Math.trunc(Number(value)) || 1));

/** Safe inside a <script type="application/ld+json">. */
export const jsonLd = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") });

/** Free text with blank lines between paragraphs. */
export const paragraphs = (text: string) => text.split(/\n{2,}/);
