import { randomInt } from "node:crypto";

/** A URL-safe slug from a gallery's name, e.g. "Chemould Prescott Road" → "chemould-prescott-road". */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
  return slug || "gallery";
}

/** The slug with a short random suffix, for when the plain one is taken. */
export function withSuffix(slug: string): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const suffix = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("");
  return `${slug.slice(0, 35).replace(/-$/, "")}-${suffix}`;
}
