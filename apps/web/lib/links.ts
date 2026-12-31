/** Videos, posts, press and voice notes about a work (bible §20). */
export interface PublicLink {
  id: string;
  provider: string;
  /** null for the gallery's own files. */
  url: string | null;
  role: string;
  title: string;
  caption: string | null;
  language: "en" | "hi" | null;
  transcript: string | null;
  /** WebVTT, for the gallery's own videos. */
  captions: string | null;
  /** The official player. null: it is only linked to. */
  player: string | null;
  file: string | null;
  cover: string | null;
}

const NAMES: Record<string, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  soundcloud: "SoundCloud",
  spotify: "Spotify",
  apple_podcasts: "Apple Podcasts",
  sketchfab: "Sketchfab",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  x: "X",
  linkedin: "LinkedIn",
  pinterest: "Pinterest",
  own_video: "Your video",
  own_audio: "Your recording",
};
export const siteOf = (l: { provider: string; url: string | null }) => NAMES[l.provider] ?? new URL(l.url!).hostname.replace(/^www\./, "");

/** One frame for each: the only addresses pages may show inside them (next.config.ts sends this list as frame-src). */
export const PLAYER_HOSTS = ["www.youtube-nocookie.com", "player.vimeo.com", "w.soundcloud.com", "open.spotify.com", "embed.podcasts.apple.com", "sketchfab.com", "www.instagram.com", "www.facebook.com"];

/** Name, and who sees it unless somebody chooses (§20.1). */
export const ROLES: Record<string, { label: string; usual: "public" | "story" | "private" }> = {
  process: { label: "How it was made", usual: "public" },
  voice: { label: "Voice note", usual: "public" },
  talk: { label: "Talk or interview", usual: "public" },
  installation: { label: "Installation or opening", usual: "public" },
  social: { label: "Social post", usual: "public" },
  press: { label: "Press", usual: "public" },
  model_3d: { label: "3D or AR", usual: "public" },
  literature: { label: "Literature", usual: "story" },
  market_record: { label: "Past sale", usual: "private" },
  internal: { label: "Internal", usual: "private" },
};
export const VISIBILITIES: Record<string, string> = { public: "Public page and story page", story: "Story page only", private: "Only the gallery" };
export const RIGHTS: Record<string, string> = { own: "It is ours", artist_permitted: "The artist permitted it", third_party_link: "Somebody else's: link to it only" };
