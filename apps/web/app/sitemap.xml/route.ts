import { SITEMAPS, xml } from "../../lib/sitemap";

export const dynamic = "force-dynamic"; // the site's address is known when it runs, not when it is built

/** WEB-014: the list of sitemaps. */
export const GET = () => xml("sitemapindex", SITEMAPS.map((name) => ({ path: `/sitemaps/${name}.xml` })));
