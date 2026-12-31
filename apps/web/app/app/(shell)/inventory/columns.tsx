import type { ReactNode } from "react";
import { STATUS_LABELS } from "./artwork-fields";

export interface Row {
  id: string;
  inventory_no: string;
  title: string;
  artist: string;
  year_made: number | null;
  status: string;
  published_at: string | null;
  category: string;
  medium: string | null;
  height_mm: number | null;
  width_mm: number | null;
  depth_mm: number | null;
  edition_size: number;
  ownership: string;
  /** Left out for people who may not see prices, or costs. */
  retail_price_minor?: number | null;
  cost_price_minor?: number | null;
  currency: string;
  updated_at: string;
  thumb: string | null;
  places: { name: string; here: boolean; copies: number }[];
}

export const money = (minor: number, currency: string) => new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);
export const OWNERSHIP: Record<string, string> = { owned: "Owned", consigned: "Consigned", loan_in: "On loan to us" };
export const upper = (word: string) => word[0]!.toUpperCase() + word.slice(1);
const price = (minor: number | null | undefined, currency: string) => (minor == null ? "—" : money(minor, currency));

export const where = (w: Row) =>
  w.places.length === 0
    ? "—"
    : w.places.map((p) => (
        <span key={p.name} className={p.here ? "tag" : "tag tag-away"}>
          {p.name}
          {(w.places.length > 1 || p.copies > 1) && ` (${p.copies})`}
        </span>
      ));

/** What the table can show beside the picture and the title. */
export const COLUMNS: Record<string, { label: string; needs?: string; cell: (w: Row) => ReactNode }> = {
  no: { label: "Inventory no.", cell: (w) => w.inventory_no },
  status: {
    label: "Availability",
    cell: (w) => (
      <>
        <span className={`tag tag-${w.status}`}>{STATUS_LABELS[w.status]}</span>
        {w.published_at && <span className="hint"> Public</span>}
      </>
    ),
  },
  place: { label: "Where", cell: where },
  price: { label: "Price", needs: "inventory.price.read", cell: (w) => price(w.retail_price_minor, w.currency) },
  cost: { label: "Cost", needs: "inventory.cost.read", cell: (w) => price(w.cost_price_minor, w.currency) },
  category: { label: "Category", cell: (w) => upper(w.category) },
  medium: { label: "Medium", cell: (w) => w.medium ?? "—" },
  size: { label: "Size", cell: (w) => { const sides = [w.height_mm, w.width_mm, w.depth_mm].filter((mm) => mm != null); return sides.length ? `${sides.map((mm) => mm / 10).join(" × ")} cm` : "—"; } },
  edition: { label: "Edition", cell: (w) => (w.edition_size > 1 ? `of ${w.edition_size}` : "Unique") },
  ownership: { label: "Ownership", cell: (w) => OWNERSHIP[w.ownership] },
  updated: { label: "Changed", cell: (w) => new Date(w.updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) },
};
export const USUAL = ["no", "status", "place", "price"];
