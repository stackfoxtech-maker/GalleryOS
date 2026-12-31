import type { MetadataRoute } from "next";
import { siteUrl } from "../lib/public";

export const dynamic = "force-dynamic";

/** Set NOINDEX on staging, so that test galleries never show in a search engine. */
export default function robots(): MetadataRoute.Robots {
  if (process.env.NOINDEX) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", disallow: ["/app", "/admin", "/auth", "/me", "/sign/", "/d/", "/i/", "/s/", "/appeal/", "/report/", "/unsubscribe/", "/board/"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
