import type { Price } from "../../catalogue/quick/quick";

export const KINDS: Record<string, string> = { wall: "Wall labels", tag: "Inventory tags", crate: "Crate labels" };

/** In millimetres. Sheets are the common A4 label sheets; on a roll every label is a page. */
export interface Size {
  name: string;
  w: number;
  h: number;
  cols: number;
  rows: number;
  roll?: boolean;
}
export const SIZES: Record<string, Size> = {
  a4_8: { name: "A4 sheet, 8 of 99.1 × 67.7 mm", w: 99.1, h: 67.7, cols: 2, rows: 4 },
  a4_14: { name: "A4 sheet, 14 of 99.1 × 38.1 mm", w: 99.1, h: 38.1, cols: 2, rows: 7 },
  a4_21: { name: "A4 sheet, 21 of 63.5 × 38.1 mm", w: 63.5, h: 38.1, cols: 3, rows: 7 },
  a4_2: { name: "A4 paper, 2 large ones to cut out", w: 210, h: 148.5, cols: 1, rows: 2 },
  roll_100_50: { name: "Roll, 100 × 50 mm", w: 100, h: 50, cols: 1, rows: 1, roll: true },
  roll_100_150: { name: "Roll, 100 × 150 mm", w: 100, h: 150, cols: 1, rows: 1, roll: true },
};
export const USUAL: Record<string, string> = { wall: "a4_8", tag: "a4_21", crate: "roll_100_150" };

export interface Label {
  id: string;
  inventory_no: string;
  artist: string;
  birth_year: number | null;
  title: string;
  year_made: number | null;
  medium: string | null;
  size: string;
  edition_size: number;
  copy: string | null;
  about: string | null;
  price: Price | null;
  url: string;
  qr: string;
  public: boolean;
}

/** The label's own words. What the record says (title, medium, story) is printed as it was written. */
export const WORDS = {
  en: { born: "born", edition: "Edition of", copy: "Copy", scan: "Scan for the story", fragile: "Fragile. Keep upright and dry.", returnTo: "If found, call", states: {} as Record<string, string> },
  hi: {
    born: "जन्म",
    edition: "संस्करण",
    copy: "प्रति",
    scan: "कहानी के लिए स्कैन करें",
    fragile: "नाज़ुक सामान। सीधा और सूखा रखें।",
    returnTo: "मिलने पर कॉल करें",
    states: { "Price on request": "कीमत पूछने पर", Sold: "बिक चुकी है", "Not for sale": "बिक्री के लिए नहीं", "On loan": "उधार पर", "On hold": "होल्ड पर", Reserved: "आरक्षित" } as Record<string, string>,
  },
};
export type Lang = keyof typeof WORDS;
