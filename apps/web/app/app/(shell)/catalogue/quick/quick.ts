export const KINDS: Record<string, string> = { price_list: "Price list", tear_sheet: "Tear sheets", certificate: "Certificate of authenticity", checklist: "Exhibition checklist" };
export const CURRENCIES = ["USD", "EUR", "GBP", "AED", "SGD"];

export type Price = { minor: number; currency: string; note: string | null } | { label: string };

export interface QuickDocument {
  kind: "price_list" | "tear_sheet" | "certificate" | "checklist";
  title: string;
  as_of: string;
  gallery: { name: string; address: string | null; email: string | null; phone: string | null };
  by: string;
  recipient: string | null;
  mark: boolean;
  show: { title: string; starts_on: string; ends_on: string; venue: string | null; curator: string | null } | null;
  prices: "none" | "retail" | "trade";
  rate: { currency: string; rate: number; from: string } | null;
  works: {
    inventory_no: string;
    artist: string;
    title: string;
    year_made: number | null;
    medium: string | null;
    size: string;
    copy: string | null;
    edition_size: number;
    credit: string | null;
    about?: string | null;
    artist_bio?: string | null;
    birth_year?: number | null;
    price?: Price;
    thumb: string | null;
    large: string | null;
  }[];
}

/** What the address of the page holds: one form, so a document can be changed, reloaded and gone back to. */
export type QuickQuery = Partial<Record<"kind" | "show" | "title" | "prices" | "trade" | "currency" | "rate" | "about" | "contact" | "mark" | "copy" | "q", string>> & { id?: string | string[] };

export function quickBody(query: QuickQuery): { body: Record<string, unknown>; error?: string } {
  const prices = query.prices ?? "none";
  const trade = Number(query.trade);
  const body = {
    kind: query.kind && query.kind in KINDS ? query.kind : "price_list",
    title: query.title?.trim() || null,
    works: [query.id ?? []].flat(),
    show_id: query.show || null,
    copy: query.copy?.trim() || null,
    prices,
    trade_bps: prices === "trade" ? Math.round(trade * 100) : null,
    currency: query.currency || null,
    rate: query.currency ? Number(query.rate?.replace(/,/g, "")) : null,
    about: query.about === "yes",
    contact_id: query.contact || null,
    mark: query.mark === "yes",
  };
  if (prices === "trade" && !(trade >= 0.01 && trade <= 90)) return { body, error: "Say how much lower the trade price is, from 0.01 to 90 percent." };
  if (prices !== "none" && body.kind !== "certificate" && query.currency && !(body.rate! > 0)) return { body, error: `Say how much one ${query.currency} costs.` };
  return { body };
}
