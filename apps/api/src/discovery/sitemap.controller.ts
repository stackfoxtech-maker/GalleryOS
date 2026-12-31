import { Controller, Get, Header, Injectable, Param } from "@nestjs/common";
import { oneOf } from "../common/input.js";
import { Db } from "../db/db.service.js";

/** Only what is listed: hidden, taken down and unpublished pages are in none of these views. */
const LISTS = {
  works: "SELECT '/artwork/' || slug AS path, updated_at AS at FROM listed_works",
  artists: "SELECT '/artist/' || artist_slug AS path, max(updated_at) AS at FROM listed_works WHERE artist_slug IS NOT NULL GROUP BY artist_slug",
  galleries: "SELECT '/g/' || slug AS path, published_at AS at FROM listed_galleries",
  shows: "SELECT '/show/' || slug AS path, published_at AS at FROM listed_shows",
  posts: "SELECT '/p/' || id AS path, coalesce(edited_at, publish_at) AS at FROM listed_posts WHERE NOT restricted",
} as const;
type List = keyof typeof LISTS;

@Injectable()
export class SitemapService {
  constructor(private readonly db: Db) {}

  /** shortcut: the newest 50,000, the most one sitemap file may hold; split a type into several files when it has more. */
  list(type: List) {
    return this.db.tx({}, async (tx) => (await tx.query(`SELECT path, at FROM (${LISTS[type]}) l ORDER BY at DESC NULLS LAST, path LIMIT 50000`)).rows);
  }
}

/** WEB-014: the public pages search engines may list, split by type. */
@Controller("v1/public/sitemap")
export class SitemapController {
  constructor(private readonly sitemap: SitemapService) {}

  @Get(":type")
  @Header("Cache-Control", "public, max-age=3600")
  get(@Param("type") type: string) {
    return this.sitemap.list(oneOf("type", type, Object.keys(LISTS) as List[]));
  }
}
