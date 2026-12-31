import { day, money } from "../invoices/invoice";

/** Who has any report at all: marketing has only the views of works. */
export const REPORT_READERS = ["finance.report.read", "presence.profile.write"];

export type Kind = "text" | "day" | "money" | "count" | "hours" | "percent";
export type Cell = string | number | null;

export interface Report {
  key: string;
  title: string;
  about: string;
  /** Whether it is about a period, or about today. */
  dated: boolean;
  located: boolean;
  from: string;
  to: string;
  today: string;
  location_id: string | null;
  own: boolean;
  figures: { label: string; value: Cell; kind: Kind }[];
  ledger: { label: string; minor: number; matches: boolean } | null;
  trend: { title: string; kind: Kind; points: { month: string; value: number }[] } | null;
  tables: { title: string; columns: { label: string; kind: Kind }[]; rows: { href?: string; cells: Cell[] }[]; count: number }[];
  notes: string[];
}

export function show(value: Cell, kind: Kind): string {
  if (value === null) return "–";
  if (kind === "money") return money(Number(value));
  if (kind === "day") return day(String(value));
  if (kind === "percent") return `${value}%`;
  if (kind === "hours") return Number(value) >= 48 ? `${Math.round(Number(value) / 2.4) / 10} days` : `${value} hours`;
  return kind === "count" ? Number(value).toLocaleString("en-IN") : String(value);
}

export const monthName = (month: string, form: "short" | "long" = "long") => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: form, year: form === "long" ? "numeric" : "2-digit", timeZone: "UTC" });

/** This month, the last one, and the financial years: what people ask for most. */
export function periods(today: string): { label: string; from: string; to: string }[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const first = (year: number, month: number) => new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
  const end = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const fy = m < 4 ? y - 1 : y;
  return [
    { label: "This month", from: first(y, m), to: today },
    { label: "Last month", from: first(y, m - 1), to: end(y, m - 1) },
    { label: "This financial year", from: first(fy, 4), to: today },
    { label: "Last financial year", from: first(fy - 1, 4), to: end(fy, 3) },
  ];
}
