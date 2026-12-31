import { config } from "../config.js";
import { imageUrl } from "../inventory/cloudinary.js";

/** An image this server signs a URL for, or null when uploads are not set up. */
export const picture = (key: string | null, size: "thumb" | "large") => (key && config.cloudinary ? imageUrl(config.cloudinary, key, size) : null);

/** What a card of a work needs from listed_works. */
export const CARD = `slug, title, year_made, medium, status, price_minor, currency, artist_name, artist_slug, gallery_name, gallery_slug,
  city, verification_level, image_key, image_alt`;

/** One work in a public list: the same shape everywhere, with its gallery always named (S-PUB-07). */
export const card = (w: Record<string, any>) => ({
  slug: w.slug,
  title: w.title,
  year_made: w.year_made,
  medium: w.medium,
  status: w.status,
  price: w.price_minor === null ? null : { minor: w.price_minor, currency: w.currency },
  artist: { name: w.artist_name, slug: w.artist_slug },
  gallery: { name: w.gallery_name, slug: w.gallery_slug, city: w.city, verified: w.verification_level >= 2 },
  image: { thumb: picture(w.image_key, "thumb"), alt: w.image_alt },
});
