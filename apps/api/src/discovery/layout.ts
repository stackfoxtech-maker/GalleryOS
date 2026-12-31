/** What an editor can set on the home page (S-ADM-06). The names are §9.1's; the ones R1 ships. */
export const MODULES = {
  H2: "Browse by medium",
  H3: "Hero",
  H4: "New this week",
  H5: "Featured shows",
  H6: "Galleries to know",
  H7: "Trending now",
  H11: "Shop by price",
} as const;
export type ModuleId = keyof typeof MODULES;

export interface Ref {
  type: "work" | "show" | "gallery";
  id: string;
  slug: string;
  name: string;
}

export interface Slide extends Ref {
  headline: string | null;
  /** Only for visitors who chose this city. */
  city: string | null;
  from: string | null;
  until: string | null;
}

export interface Layout {
  modules: { id: ModuleId; hidden: boolean }[];
  /** Categories that come first in H2; the others follow by how many works they have. */
  categories: string[];
  /** In order of priority; the first 5 that are due are shown. */
  hero: Slide[];
  pins: Ref[];
  /** Kept out of every rail; a gallery with all its works and shows. Its own pages and search are not touched. */
  excluded: Ref[];
}

export const HERO_MAX = 5;
export const FIRST: Layout = { modules: (Object.keys(MODULES) as ModuleId[]).map((id) => ({ id, hidden: false })), categories: [], hero: [], pins: [], excluded: [] };

/** The modules to show, in order. One that is newer than the layout comes at the end rather than going missing. */
export function order(layout: Layout): ModuleId[] {
  const known = layout.modules.filter((m) => m.id in MODULES);
  const added = FIRST.modules.filter((m) => !known.some((k) => k.id === m.id));
  return [...known, ...added].filter((m) => !m.hidden).map((m) => m.id);
}

export const due = (s: Slide, at: Date, city: string | null) =>
  (!s.from || new Date(s.from) <= at) && (!s.until || new Date(s.until) > at) && (!s.city || s.city.toLowerCase() === city);

/** "https://…/show/monsoon", "/g/red" or "artwork/x" as what it points to. */
export function readLink(link: string): Pick<Ref, "type" | "slug"> | null {
  const found = /(?:^|\/)(artwork|show|g)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?(?:[?#].*)?$/.exec(link.trim());
  return found && { type: ({ artwork: "work", show: "show", g: "gallery" } as const)[found[1] as "artwork" | "show" | "g"], slug: found[2]! };
}

export const linkOf = (r: Pick<Ref, "type" | "slug">) => `/${{ work: "artwork", show: "show", gallery: "g" }[r.type]}/${r.slug}`;
