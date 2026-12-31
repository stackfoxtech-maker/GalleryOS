import { siteUrl } from "./public";

/** One sitemap for each kind of page (§35 "sitemaps split by type"). */
export const SITEMAPS = ["pages", "works", "artists", "galleries", "shows", "posts"] as const;

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function xml(root: "urlset" | "sitemapindex", entries: { path: string; at?: string | null }[]): Response {
  const item = root === "urlset" ? "url" : "sitemap";
  const body = entries.map((e) => `<${item}><loc>${escape(siteUrl() + e.path)}</loc>${e.at ? `<lastmod>${new Date(e.at).toISOString()}</lastmod>` : ""}</${item}>`).join("\n");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</${root}>\n`, {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
