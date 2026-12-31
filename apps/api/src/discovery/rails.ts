/** A work in a rail, with what the rules of §9.2 look at. */
export interface Pick {
  slug: string;
  artist_slug: string;
  gallery_slug: string;
}

export const RAIL = 12;
export const RAIL_MIN = 4;

/**
 * §9.2: at most 2 works from one gallery and 2 from one artist in a rail, and none that an earlier rail took. A rail
 * with fewer than 4 is left out (null) and gives its works back.
 */
export function rail<T extends Pick>(candidates: T[], taken: Set<string>): T[] | null {
  const count = new Map<string, number>();
  const picked: T[] = [];
  for (const w of candidates) {
    if (picked.length === RAIL) break;
    const [g, a] = [`g:${w.gallery_slug}`, `a:${w.artist_slug}`];
    if (taken.has(w.slug) || (count.get(g) ?? 0) >= 2 || (count.get(a) ?? 0) >= 2) continue;
    count.set(g, (count.get(g) ?? 0) + 1).set(a, (count.get(a) ?? 0) + 1);
    picked.push(w);
  }
  if (picked.length < RAIL_MIN) return null;
  for (const w of picked) taken.add(w.slug);
  return picked;
}
