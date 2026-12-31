/** Where a pasted address leads, and the official player for it (bible §20.2). Nothing here goes to the network. */
export type Provider = "youtube" | "vimeo" | "soundcloud" | "spotify" | "apple_podcasts" | "sketchfab" | "instagram" | "facebook" | "tiktok" | "x" | "linkedin" | "pinterest" | "web";

export interface Address {
  provider: Provider;
  url: string;
  /** The provider's own id, so one video pasted in two forms is one link. */
  ref: string | null;
}

const HOSTS: [RegExp, Provider][] = [
  [/^(youtube\.com|youtu\.be|youtube-nocookie\.com|music\.youtube\.com)$/, "youtube"],
  [/^(player\.)?vimeo\.com$/, "vimeo"],
  [/^(on\.)?soundcloud\.com$/, "soundcloud"],
  [/^open\.spotify\.com$/, "spotify"],
  [/^podcasts\.apple\.com$/, "apple_podcasts"],
  [/^sketchfab\.com$/, "sketchfab"],
  [/^instagram\.com$/, "instagram"],
  [/^(facebook\.com|fb\.watch)$/, "facebook"],
  [/^((vm|vt)\.)?tiktok\.com$/, "tiktok"],
  [/^(x|twitter)\.com$/, "x"],
  [/^([a-z]{2}\.)?linkedin\.com$/, "linkedin"],
  [/^(pin\.it|([a-z]{2}\.)?pinterest\.[a-z.]+)$/, "pinterest"],
];
/** Added by the site the address was copied from, to follow people. */
const TRACKING = /^(utm_.*|fbclid|gclid|igsh|igshid|si|feature|mibextid)$/i;

/** null when it is not a web address that can be linked to. "example.org/x" and http addresses become https. */
export function readAddress(pasted: string): Address | null {
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(pasted) ? pasted.replace(/^http:/i, "https:") : `https://${pasted}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || !u.hostname.includes(".")) return null;
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  const host = u.hostname.replace(/^(www|m)\./, "");
  const provider = HOSTS.find(([h]) => h.test(host))?.[1] ?? "web";
  const ref = REFS[provider]?.(u, host) ?? null;
  const url = ref && CANONICAL[provider] ? CANONICAL[provider](ref) : u.href;
  return url.length <= 2000 ? { provider, url, ref } : null;
}

const REFS: Partial<Record<Provider, (u: URL, host: string) => string | null | undefined>> = {
  youtube: (u, host) => {
    const id = host === "youtu.be" ? u.pathname.slice(1) : (u.searchParams.get("v") ?? /^\/(?:embed|shorts|live|v)\/([^/]+)/.exec(u.pathname)?.[1]);
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  },
  vimeo: (u) => {
    const m = /\/(\d{5,})(?:\/([0-9a-f]{6,}))?\/?$/.exec(u.pathname);
    const h = m?.[2] ?? u.searchParams.get("h");
    return m && (h && /^[0-9a-f]+$/.test(h) ? `${m[1]}/${h}` : m[1]);
  },
  spotify: (u) => /^\/(?:intl-[a-z]+\/)?((?:track|album|playlist|episode|show|artist)\/[A-Za-z0-9]{10,40})\/?$/.exec(u.pathname)?.[1],
  apple_podcasts: (u) => (/^\/[a-z]{2}\/podcast\/.*id\d+$/.test(u.pathname) ? u.pathname + (/^\d+$/.test(u.searchParams.get("i") ?? "") ? `?i=${u.searchParams.get("i")}` : "") : null),
  sketchfab: (u) => /^\/(?:3d-models|models)\/(?:.*-)?([0-9a-f]{32})\b/.exec(u.pathname)?.[1],
  instagram: (u) => /^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{5,40})\/?/.exec(u.pathname)?.[1],
};
const CANONICAL: Partial<Record<Provider, (ref: string) => string>> = {
  youtube: (id) => `https://www.youtube.com/watch?v=${id}`,
  vimeo: (id) => `https://vimeo.com/${id}`,
  spotify: (id) => `https://open.spotify.com/${id}`,
  instagram: (id) => `https://www.instagram.com/p/${id}/`,
};

/** The official player, or null for a plain card. The hosts are the web app's frame-src: change both together. */
export function player({ provider, url, ref }: { provider: string; url: string | null; ref: string | null }): string | null {
  if (!url) return null;
  if (provider === "facebook") {
    const u = new URL(url);
    if (!/(^|\.)facebook\.com$/.test(u.hostname)) return null; // fb.watch says nothing about what it leads to
    const video = /\/videos\/|\/reel\/|^\/watch/.test(u.pathname);
    return video || /\/(posts|photos)\/|^\/(permalink|photo|story)/.test(u.pathname) ? `https://www.facebook.com/plugins/${video ? "video" : "post"}.php?href=${encodeURIComponent(url)}` : null;
  }
  if (provider === "soundcloud") {
    const u = new URL(url);
    return /(^|www\.|m\.)soundcloud\.com$/.test(u.hostname) && !u.hostname.startsWith("on.") && /^\/[^/]+\/[^/]+/.test(u.pathname) ? `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&visual=true` : null;
  }
  if (!ref) return null;
  switch (provider) {
    case "youtube":
      return `https://www.youtube-nocookie.com/embed/${ref}?autoplay=1&rel=0`;
    case "vimeo": {
      const [id, h] = ref.split("/");
      return `https://player.vimeo.com/video/${id}?${h ? `h=${h}&` : ""}autoplay=1&dnt=1`;
    }
    case "spotify":
      return `https://open.spotify.com/embed/${ref}`;
    case "apple_podcasts":
      return `https://embed.podcasts.apple.com${ref}`;
    case "sketchfab":
      return `https://sketchfab.com/models/${ref}/embed?autostart=1&dnt=1`;
    case "instagram":
      return `https://www.instagram.com/p/${ref}/embed/`;
    default:
      return null;
  }
}

/** Where the provider says whether something still exists: its page answers 200 even for a video that is gone. */
const OEMBED: Partial<Record<string, string>> = {
  youtube: "https://www.youtube.com/oembed?format=json&url=",
  vimeo: "https://vimeo.com/api/oembed.json?url=",
  soundcloud: "https://soundcloud.com/oembed?format=json&url=",
  spotify: "https://open.spotify.com/oembed?url=",
  sketchfab: "https://sketchfab.com/oembed?url=",
};
export const checkAddress = (provider: string, url: string) => (OEMBED[provider] ? OEMBED[provider] + encodeURIComponent(url) : url);

/** Sites that turn robots away (403, 429, 999) say nothing about the page, so those count as fine. */
export function verdict(provider: string, status: number): "ok" | "gone" | "failed" {
  if (status === 404 || status === 410 || (OEMBED[provider] && (status === 400 || status === 403))) return "gone";
  return status >= 500 && status !== 999 ? "failed" : "ok";
}
