import type { Image } from "../inventory/[id]/images";

export const STATES = { upcoming: "Coming", open: "Open", past: "Ended", cancelled: "Cancelled" } as const;

export interface ShowRow {
  id: string;
  title: string;
  starts_on: string;
  ends_on: string;
  venue_name: string | null;
  venue_city: string | null;
  published: boolean;
  state: keyof typeof STATES;
  works: number;
}

export interface Show extends Omit<ShowRow, "works"> {
  slug: string;
  preview_on: string | null;
  opening_at: string | null;
  curator: string | null;
  statement: string | null;
  credits: string | null;
  place_id: string | null;
  venue_address: string | null;
  venue_timezone: string;
  version: number;
  works: {
    edition_id: string;
    artwork_id: string;
    title: string;
    inventory_no: string;
    artist: string;
    edition_size: number;
    kind: "numbered" | "ap" | "hc";
    copy_no: number;
    sold: boolean;
    thumb: string | null;
    warnings: string[];
  }[];
  images: Image[];
  places: { id: string; name: string | null; address: string; city: string | null }[];
  gallery_public: boolean;
  may: { edit: boolean; publish: boolean };
}
