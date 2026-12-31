import { createHmac } from "node:crypto";
import { sizeOf, type WorkFacts } from "../inventory/describe.js";

export const KINDS = { price_list: "Price list", tear_sheet: "Tear sheet", certificate: "Certificate of authenticity", checklist: "Exhibition checklist" } as const;
export type Kind = keyof typeof KINDS;
export const PRICES = ["none", "retail", "trade"] as const;
export const CURRENCIES = ["USD", "EUR", "GBP", "AED", "SGD"] as const;

export interface PriceOptions {
  prices: (typeof PRICES)[number];
  /** The reduction for the trade, in hundredths of a percent. */
  trade_bps: number;
  /** Show prices in this currency, at this many units of the gallery's own currency for one of it. */
  currency: string | null;
  rate: number | null;
}

export interface SourceWork extends WorkFacts {
  id: string;
  inventory_no: string;
  status: string;
  about: string | null;
  artist_bio: string | null;
  birth_year: number | null;
  edition_size: number;
  copy: string | null;
  retail_price_minor: number | null;
  currency: string;
  price_visibility: string;
  picture: string | null;
  credit: string | null;
}

export type Price = { minor: number; currency: string; note: string | null } | { label: string };

const GONE: Record<string, string> = { sold: "Sold", not_for_sale: "Not for sale", on_loan: "On loan" };
const WAITS: Record<string, string> = { on_hold: "On hold", reserved: "Reserved" };

/**
 * §19.3 "Price display follows price visibility and recipient": a hidden price is never written, and one on request
 * only for a named person. A checklist gives values for the insurer, so there a sold work keeps its value.
 */
export function priceOf(w: Pick<SourceWork, "status" | "retail_price_minor" | "currency" | "price_visibility">, o: PriceOptions, named: boolean, kind: Kind): Price {
  if (GONE[w.status] && kind !== "checklist") return { label: GONE[w.status]! };
  if (w.retail_price_minor === null || w.price_visibility === "hidden" || (w.price_visibility !== "public" && !named)) return { label: "Price on request" };
  const convert = o.currency !== null && o.currency !== w.currency;
  let minor = o.prices === "trade" ? (w.retail_price_minor * (10_000 - o.trade_bps)) / 10_000 : w.retail_price_minor;
  if (convert) minor /= o.rate!;
  if (convert || o.prices === "trade") minor = Math.round(minor / 100) * 100; // whole rupees or dollars
  return { minor, currency: convert ? o.currency! : w.currency, note: GONE[w.status] ?? WAITS[w.status] ?? null };
}

/** What the sender has to know before it goes out (S-CAT-04 "Work sold since selection: warning before send"). */
export function warningsFor(w: SourceWork, kind: Kind, o: PriceOptions, named: boolean): string[] {
  const forSale = kind === "price_list" || kind === "tear_sheet";
  return [
    forSale && GONE[w.status] && `${w.title}: ${GONE[w.status]!.toLowerCase()}`,
    forSale && WAITS[w.status] && `${w.title}: ${WAITS[w.status]!.toLowerCase()}`,
    w.status === "draft" && `${w.title}: the record is still a draft`,
    !w.picture && `${w.title}: no picture`,
    o.prices !== "none" && w.retail_price_minor === null && `${w.title}: no price in the record`,
    o.prices !== "none" && w.retail_price_minor !== null && w.price_visibility === "hidden" && `${w.title}: its price is hidden, so the document says "Price on request"`,
    o.prices !== "none" && w.retail_price_minor !== null && w.price_visibility !== "public" && w.price_visibility !== "hidden" && !named && `${w.title}: its price is on request, so it is only written for a named person`,
  ].filter((t): t is string => Boolean(t));
}

/** What stops a certificate: it has to say exactly which object it is about. */
export function problemsFor(w: SourceWork, kind: Kind): string[] {
  if (kind !== "certificate") return [];
  return [!w.medium && "the medium", !(w.height_mm && w.width_mm) && "the size", w.edition_size > 1 && !w.copy && "which copy it is"].filter(Boolean).map((t) => `${w.title}: a certificate needs ${t}`);
}

export interface Header {
  kind: Kind;
  title: string;
  /** The day the prices and availability are from. */
  as_of: string;
  gallery: { name: string; address: string | null; email: string | null; phone: string | null };
  by: string;
  recipient: string | null;
  mark: boolean;
  show: { title: string; starts_on: string; ends_on: string; venue: string | null; curator: string | null } | null;
}

/** Everything the reader sees, as the text that is stored and hashed. Pictures are keys until they are shown. */
export function writeQuick(h: Header, works: SourceWork[], o: PriceOptions, about: boolean): string {
  const rate = o.currency && works.some((w) => w.currency !== o.currency) ? { currency: o.currency, rate: o.rate, from: works.find((w) => w.currency !== o.currency)!.currency } : null;
  return JSON.stringify({
    ...h,
    prices: o.prices,
    rate: o.prices === "none" ? null : rate,
    works: works.map((w) => ({
      inventory_no: w.inventory_no,
      artist: w.artist,
      title: w.title,
      year_made: w.year_made,
      medium: w.medium,
      size: sizeOf(w),
      copy: w.copy,
      edition_size: w.edition_size,
      picture: w.picture,
      credit: w.credit,
      ...(about && { about: w.about, artist_bio: w.artist_bio, birth_year: w.birth_year }),
      ...(o.prices !== "none" && { price: priceOf(w, o, h.recipient !== null, h.kind) }),
    })),
  });
}

/** The unguessable part of a link to a document, made again when needed, so none is stored. */
export const sharingSeal = (key: Buffer, id: string) => createHmac("sha256", key).update(`publication:${id}`).digest("base64url").slice(0, 32);
