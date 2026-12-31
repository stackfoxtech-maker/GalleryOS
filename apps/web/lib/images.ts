/** What a picture of a work shows (S-INV-04); the main one is simply the first that visitors may see. */
export const IMAGE_ROLES: Record<string, string> = {
  view: "The work",
  detail: "A detail",
  back: "The back",
  signature: "The signature",
  installation: "Installed in a room",
  process: "Being made",
  condition: "Its condition",
};
export const IMAGE_RIGHTS: Record<string, string> = {
  unknown: "Not checked yet",
  owned: "The gallery's own picture",
  licensed: "Licensed",
  artist_permission: "The artist allowed it",
};

/** How wide it prints sharply at 300 dots an inch, when that is under 20 cm on its long side. */
export function smallForPrint(width: number | null, height: number | null): string | null {
  if (!width || !height || Math.max(width, height) >= 2362) return null;
  const cm = (px: number) => Math.round((px / 300) * 2.54);
  return `Small for print: ${width} × ${height} pixels, sharp up to about ${cm(width)} × ${cm(height)} cm.`;
}
