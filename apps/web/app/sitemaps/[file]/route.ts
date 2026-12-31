import { publicApi } from "../../../lib/public";
import { SITEMAPS, xml } from "../../../lib/sitemap";

const PAGES = ["/", "/artworks", "/galleries", "/shows", "/feed", "/help", "/legal"];

/** WEB-014: every public page of one kind, e.g. /sitemaps/works.xml. */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const name = SITEMAPS.find((n) => `${n}.xml` === file);
  if (!name) return new Response("Not found", { status: 404 });
  return xml("urlset", name === "pages" ? PAGES.map((path) => ({ path })) : ((await publicApi<{ path: string; at: string | null }[]>(`/sitemap/${name}`)) ?? []));
}
