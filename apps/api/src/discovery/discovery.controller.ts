import { Controller, Get, Header, Param, Query } from "@nestjs/common";
import { oneOf, text } from "../common/input.js";
import { invalid } from "../common/problem.js";
import { CATEGORIES, STYLES, SUBJECTS } from "../inventory/artworks.service.js";
import { parseArea } from "../presence/pin.js";
import { pageNumber } from "../presence/presence.controller.js";
import { DiscoveryService, GALLERY_SORTS, ORIENTATIONS, PRICE_BANDS, SIZES, SORTS } from "./discovery.service.js";

type Query = Record<string, unknown>;
const NO_STORE = "no-store"; // §9.2: a sold work leaves every list at once
const choice = <T extends string>(q: Query, name: string, allowed: readonly T[]) => (q[name] ? oneOf(name, q[name], allowed) : null);
const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T & string)[];

/** What visitors find (bible: GET /v1/home, /v1/artworks, /v1/galleries, /v1/search), under /v1/public like the pages. */
@Controller("v1/public")
export class DiscoveryController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Get("home")
  @Header("Cache-Control", NO_STORE)
  home(@Query("city") city: unknown) {
    return this.discovery.home(text("city", city, 80));
  }

  @Get("artworks")
  @Header("Cache-Control", NO_STORE)
  works(@Query() q: Query) {
    return this.discovery.works({
      q: text("q", q.q, 100),
      category: choice(q, "category", CATEGORIES),
      style: choice(q, "style", STYLES),
      subject: choice(q, "subject", SUBJECTS),
      price: choice(q, "price", [...keys(PRICE_BANDS), "on-request"] as const),
      size: choice(q, "size", keys(SIZES)),
      orientation: choice(q, "orientation", ORIENTATIONS),
      city: text("city", q.city, 80),
      artist: text("artist", q.artist, 120),
      gallery: text("gallery", q.gallery, 120),
      available: q.available === "1",
      verified: q.verified === "1",
      no_ai: q.no_ai === "1",
      sort: oneOf("sort", q.sort, SORTS, "recommended"),
      page: pageNumber(q.page),
    });
  }

  @Get("galleries")
  @Header("Cache-Control", NO_STORE)
  galleries(@Query() q: Query) {
    return this.discovery.galleries({
      q: text("q", q.q, 100),
      city: text("city", q.city, 80),
      specialism: text("specialism", q.specialism, 50)?.toLowerCase() ?? null,
      verified: q.verified === "1",
      open: q.open === "1",
      step_free: q.step_free === "1",
      area: parseArea(q.area),
      map: q.map === "1",
      sort: oneOf("sort", q.sort, GALLERY_SORTS, "recommended"),
      page: pageNumber(q.page),
    });
  }

  @Get("landing/:city")
  @Header("Cache-Control", NO_STORE)
  landing(@Param("city") city: string, @Query("specialism") specialism: unknown, @Query("page") page: unknown) {
    return this.discovery.landing(city, text("specialism", specialism, 60), pageNumber(page));
  }

  @Get("search")
  @Header("Cache-Control", NO_STORE)
  search(@Query("q") q: unknown) {
    return this.discovery.search(text("q", q, 100, true)!);
  }

  @Get("search/suggest")
  @Header("Cache-Control", "public, max-age=60")
  suggest(@Query("q") q: unknown) {
    const typed = text("q", q, 100, true)!;
    if (typed.length < 2) invalid("Type at least 2 letters");
    return this.discovery.suggest(typed);
  }
}
