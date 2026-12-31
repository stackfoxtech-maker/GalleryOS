import { siteUrl } from "../../lib/public";

export const dynamic = "force-dynamic";

/** PLT-014, §27.7: what a program that reads the site should know. */
export function GET() {
  const at = siteUrl();
  return new Response(
    `# Gallery OS

> Art galleries in India put their works, artists and exhibitions here. Anyone can look without an account, and ask a gallery about a work.

Every work names its gallery, which sells it and answers for what the page says. "Price on request" means that the gallery keeps the price to itself: ask the gallery, do not guess one. A work can be sold or taken down at any time, so read its page again before you rely on it.

## Pages

- [Artworks](${at}/artworks): all works. Filters go in the address: q, category, city, price, size, sort and page.
- [Galleries](${at}/galleries): all galleries, by city.
- [Shows](${at}/shows): exhibitions that are on, coming and past.
- One work: ${at}/artwork/{name}, with schema.org VisualArtwork data, and an Offer when the price is public
- One artist: ${at}/artist/{name}, with Person data
- One gallery: ${at}/g/{name}, with ArtGallery data
- One show: ${at}/show/{name}, with ExhibitionEvent data

## Lists of every page

- [Sitemaps](${at}/sitemap.xml): works, artists, galleries, shows and posts, with the day each changed

## Rules

- [Terms and policies](${at}/legal)
- Pictures and texts belong to the galleries and artists. Ask them before you use one elsewhere.
- Do not send enquiries, make accounts or accept terms for a person who has not agreed to it first.
`,
    { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } },
  );
}
