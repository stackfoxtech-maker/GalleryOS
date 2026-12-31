import type { Report } from "./reports/report";

/** The figures someone chose to see, in their order. shortcut: kept in this browser; keep it with the membership if people ask for it on every device. */
export const FIGURES_COOKIE = "gos_figures";

export interface Dashboard {
  from: string;
  to: string;
  today: string;
  figures: { key: string; label: string; now: boolean; value: number | null; kind: "money" | "count"; href: string }[];
  choices: { key: string; label: string }[];
  sales: { trend: Report["trend"]; from: string; to: string } | null;
  viewed: { href: string; title: string; artist: string; views: number }[] | null;
  calendar: { href: string; title: string; what: string }[];
  activity: { all: boolean; entries: { id: string; at: string; person: string | null; action: string; about: string | null }[] };
}
