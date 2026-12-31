import { ENTRY_LABELS } from "../../../../lib/artists";
import type { STATE_LABELS } from "../consignments/agreement";
import type { STATUS } from "../payouts/payout";
import type { Image } from "../inventory/[id]/images";

export const REPRESENTATION = { represented: "Represented", shown: "Shown", former: "Former" } as const;

export interface Profile {
  name: string;
  also_known: string | null;
  birth_year: number | null;
  death_year: number | null;
  city: string | null;
  bio: string | null;
  website: string | null;
  instagram: string | null;
  representation: keyof typeof REPRESENTATION;
  art_treasure: boolean;
  notes: string | null;
  /** Only sent to those who may read agreements with their terms. */
  artist_share_bps?: number | null;
}

export interface Artist extends Profile {
  id: string;
  estate: boolean;
  /** On the platform's own list of art treasures. */
  listed_treasure: boolean;
  /** Their public page, and the other galleries on it. No slug while none of the works is on a public profile. */
  page: { slug: string | null; others: string[] };
  matches: { identity_id: string; slug: string; name: string; birth_year: number | null; galleries: string }[];
  works: { id: string; inventory_no: string; title: string; year_made: number | null; status: string; published_at: string | null; no_agreement: boolean }[];
  entries: { id: string; kind: keyof typeof ENTRY_LABELS; title: string; place: string | null; year: number | null; url: string | null }[];
  shows: { id: string; title: string; starts_on: string; ends_on: string; cancelled: boolean }[];
  contact: { id: string; full_name: string; email: string | null; phone: string | null; last_visit: string | null } | null;
  agreements: { id: string; reference: string; state: keyof typeof STATE_LABELS; starts_on: string | null; ends_on: string | null; artist_share_bps: number }[] | null;
  money: { due_minor: number; later_minor: number; held_minor: number; statements: { id: string; number: string; net_minor: number; status: keyof typeof STATUS; paid_on: string | null }[] } | null;
  images: Image[];
}

export const life = (a: { birth_year: number | null; death_year: number | null }) =>
  a.birth_year && a.death_year ? `${a.birth_year}–${a.death_year}` : a.birth_year ? `b. ${a.birth_year}` : a.death_year ? `d. ${a.death_year}` : null;
