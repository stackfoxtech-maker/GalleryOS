import { toCsv } from "../common/csv.js";

export type Kind = "text" | "day" | "money" | "count" | "hours" | "percent";
export type Cell = string | number | null;
export interface Table {
  title: string;
  columns: { label: string; kind: Kind }[];
  /** `href` is the console page the row opens. */
  rows: { href?: string; cells: Cell[] }[];
}
export interface Trend {
  title: string;
  kind: Kind;
  points: { month: string; value: number }[];
}

/** Fewer records than this say nothing about a trend, a median or a share, so only counts are shown (S-RPT-01). */
export const ENOUGH = 5;

/** One point for each month from `from` to `to`, empty months too. Null when there is too little to draw. */
export function trend(title: string, kind: Kind, from: string, to: string, records: { day: string; value: number }[]): Trend | null {
  const totals = new Map<string, number>();
  for (let [y, m] = from.split("-").map(Number) as [number, number]; ; m === 12 ? (y++, (m = 1)) : m++) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    if (month > to.slice(0, 7)) break;
    totals.set(month, 0);
  }
  for (const r of records) totals.set(r.day.slice(0, 7), (totals.get(r.day.slice(0, 7)) ?? 0) + r.value);
  if (records.length < ENOUGH || new Set(records.map((r) => r.day.slice(0, 7))).size < 3) return null;
  return { title, kind, points: [...totals].map(([month, value]) => ({ month, value })) };
}

/** `records` under the key each one has, in the order the keys first come. */
export function group<T>(records: T[], key: (r: T) => string): Map<string, T[]> {
  const found = new Map<string, T[]>();
  for (const r of records) {
    const of = found.get(key(r));
    if (of) of.push(r);
    else found.set(key(r), [r]);
  }
  return found;
}

export const sum = <T>(records: T[], value: (r: T) => number) => records.reduce((n, r) => n + value(r), 0);

/** Amounts in rupees, as numbers a spreadsheet can add up. */
export function tableCsv({ columns, rows }: Table): string {
  return toCsv([
    columns.map((c) => (c.kind === "money" ? `${c.label} (INR)` : c.kind === "hours" ? `${c.label} (hours)` : c.kind === "percent" ? `${c.label} (%)` : c.label)),
    ...rows.map((r) => r.cells.map((v, i) => (columns[i]!.kind === "money" && v !== null ? Number(v) / 100 : v))),
  ]);
}
