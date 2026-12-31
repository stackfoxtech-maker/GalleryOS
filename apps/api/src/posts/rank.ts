/** A post that may go in someone's feed, with what §12.4 looks at. */
export interface Candidate {
  id: string;
  author: string;
  followers: number;
  published: Date;
  likes: number;
  comments: number;
  impressions: number;
  /** Verification level, 0 to 3. */
  trust: number;
  follows_gallery: boolean;
  /** The name of a followed artist whose work it tags. */
  follows_artist: string | null;
  follows_show: boolean;
  /** How many of this gallery's posts they liked in the last 90 days. */
  liked: number;
  local: boolean;
  seen: boolean;
}

export type Reason = "follow_gallery" | "follow_artist" | "follow_show" | "liked" | "local" | "new";

/**
 * §12.4 ranking v1: rules, no learning.
 * shortcut: taste is a followed artist until there are taste vectors, distance is the same city or not until places have
 * coordinates, and quality leaves saves out until they exist.
 */
export function score(c: Candidate, at: Date): number {
  const affinity = Math.min(1, (c.follows_gallery ? 0.6 : 0) + (c.follows_show ? 0.4 : 0) + Math.min(0.4, c.liked * 0.1));
  const freshness = Math.exp(-(at.getTime() - c.published.getTime()) / 3_600_000 / 36);
  const quality = Math.min(1, (c.comments * 2 + c.likes + 3) / (c.impressions + 100));
  return 0.3 * affinity + 0.2 * freshness + 0.2 * quality + 0.15 * (c.follows_artist ? 1 : 0) + 0.1 * (c.local ? 1 : 0) + 0.05 * Math.min(1, c.trust / 2) - (c.seen ? 0.3 : 0);
}

/** "Why am I seeing this?": the strongest personal reason, or that it is new. Nothing about the person beyond what they did here. */
export function reason(c: Candidate): Reason {
  if (c.follows_gallery) return "follow_gallery";
  if (c.follows_artist) return "follow_artist";
  if (c.follows_show) return "follow_show";
  if (c.liked) return "liked";
  return c.local ? "local" : "new";
}

const SMALL = 500; // followers

/** Best first, then in every ten: at most 2 from one author, and at least 1 local and 1 from a small gallery while there are any. */
export function rank<T extends Candidate>(candidates: T[], at: Date): T[] {
  const left = candidates.map((c) => ({ c, s: score(c, at) })).sort((a, b) => b.s - a.s || (a.c.id < b.c.id ? 1 : -1)).map((x) => x.c);
  const out: T[] = [];
  while (left.length) {
    const ten = out.slice(out.length - (out.length % 10));
    const allowed = (c: T) => ten.filter((t) => t.author === c.author).length < 2;
    const owed = [(c: T) => c.local, (c: T) => c.followers < SMALL].filter((want) => !ten.some(want) && left.some((c) => want(c) && allowed(c)));
    const want = 10 - ten.length <= owed.length ? owed[0] : undefined;
    // With only a few galleries the author rule would end the feed early; then the best of the rest follows.
    const pick = Math.max(0, left.findIndex((c) => allowed(c) && (!want || want(c))));
    out.push(...left.splice(pick, 1));
  }
  return out;
}
