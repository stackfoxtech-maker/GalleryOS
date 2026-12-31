export const CATEGORIES: Record<string, string> = {
  painting: "Painting",
  photograph: "Photography",
  sculpture: "Sculpture",
  print: "Prints",
  drawing: "Works on paper",
  textile: "Textile",
  ceramic: "Ceramics",
  digital: "Digital",
  other: "Other",
};
export const PRICES: Record<string, string> = {
  "under-25k": "Under ₹25,000",
  "25k-1l": "₹25,000 to ₹1 lakh",
  "1l-5l": "₹1 lakh to ₹5 lakh",
  "over-5l": "₹5 lakh and over",
  "on-request": "Price on request",
};
export const SIZES: Record<string, string> = { small: "Small, under 40 cm", medium: "Medium, 40 to 100 cm", large: "Large, 100 to 180 cm", "extra-large": "Extra large, over 180 cm" };
export const ORIENTATIONS: Record<string, string> = { portrait: "Portrait", landscape: "Landscape", square: "Square" };
export const SORTS: Record<string, string> = { recommended: "Recommended", newest: "Newest", "price-up": "Price, low to high", "price-down": "Price, high to low", updated: "Recently updated" };

/** How large the pictures are; the usual size has no name in the address. */
export const VIEWS: Record<string, string> = { small: "Small", "": "Medium", large: "Large" };

export type Query = Record<string, string | string[] | undefined>;

/** The named parameters that hold something, once each and in this order, so one search has one address. */
export function kept(query: Query, names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.flatMap((n) => (typeof query[n] === "string" && query[n].trim() ? [[n, query[n].trim()]] : [])));
}

export const address = (path: string, params: Record<string, string>) => {
  const query = new URLSearchParams(params).toString();
  return query ? `${path}?${query}` : path;
};

export const without = (params: Record<string, string>, name: string) => Object.fromEntries(Object.entries(params).filter(([n]) => n !== name));

export const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** A public name that is close to what someone typed. */
export interface Suggestion {
  kind: "artist" | "gallery" | "show" | "work";
  name: string;
  slug: string;
}
export const SUGGESTED: Record<Suggestion["kind"], string> = { artist: "/artist/", gallery: "/g/", show: "/show/", work: "/artwork/" };
