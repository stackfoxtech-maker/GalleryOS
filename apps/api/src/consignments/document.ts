import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export interface Clause {
  title: string;
  text: string;
}
export interface Terms {
  /** Who bears a discount: both, in proportion, or the gallery alone. */
  discount: "shared" | "gallery";
  /** Days in which a buyer may return a work; the payout waits for them. */
  return_days: number;
  /** Days to pay out after that. */
  pay_days: number;
  clauses: Clause[];
}

export interface Agreement {
  reference: string;
  party_name: string;
  party_address: string | null;
  starts_on: string;
  ends_on: string | null;
  artist_share_bps: number;
  terms: Terms;
}
export interface AgreementWork {
  inventory_no: string;
  artist: string;
  title: string;
  year_made: number | null;
  medium: string | null;
  height_mm: number | null;
  width_mm: number | null;
  depth_mm: number | null;
  edition_size: number;
  agreed_price_minor: number | null;
  artist_share_bps: number | null;
}

/** The library: where a first agreement starts. shortcut: wording for a lawyer to review before galleries rely on it. */
export const CLAUSES: Clause[] = [
  { title: "Insurance", text: "The gallery insures the works against loss and damage at the agreed prices, less its own share, from the day it receives them until they are sold or returned." },
  { title: "Expenses", text: "Each side pays its own expenses. Framing, photography and transport are deducted from the owner's share only if both agreed to them in writing beforehand." },
  { title: "Care", text: "The gallery handles, stores and shows the works with professional care, records their condition when they arrive and leave, and reports any damage at once." },
  { title: "Images", text: "The gallery may photograph the works and use the images to present and promote them, with credit. Copyright stays with the artist." },
  { title: "Return and ending", text: "Unsold works are returned within 30 days of the end of this agreement. Either side may end it with 30 days' notice in writing. Sales made before the end are paid out as agreed." },
  { title: "Law", text: "This agreement is made under the laws of India. The two sides first try to settle a dispute by talking." },
];

const percent = (bps: number) => `${bps / 100}%`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "UTC" });

/** The clauses about money and title always say what the system does: they are made from the terms, not typed. */
export function fixedClauses(a: Agreement): Clause[] {
  const { discount, return_days, pay_days } = a.terms;
  return [
    { title: "Ownership", text: `The works belong to ${a.party_name} until a buyer has paid for them. The gallery receives them on consignment, on a delivery challan. Receiving them is not a purchase or a sale.` },
    { title: "Term", text: a.ends_on ? `This agreement runs from ${day(a.starts_on)} to ${day(a.ends_on)}, both days included.` : `This agreement runs from ${day(a.starts_on)} until one side ends it.` },
    {
      title: "Share",
      text: `Of the price of each sale, without tax, ${a.party_name} receives ${percent(a.artist_share_bps)} and the gallery keeps the rest, unless another share is written beside a work. ${
        discount === "shared" ? "The share is worked out on the price after any discount, so both sides bear a discount in proportion." : `The gallery bears any discount alone: the share of ${a.party_name} is worked out on the price before it.`
      }`,
    },
    {
      title: "Payment",
      text: `The gallery pays ${pay_days ? `within ${pay_days} days` : "at once"} after ${return_days ? `the buyer has paid in full and ${return_days} days for a return have passed` : "the buyer has paid in full"}, with a statement for each sale.`,
    },
  ];
}

/** Everything the signer sees, as the text that is stored and hashed. */
export function writeDocument(a: Agreement, gallery: { name: string; address: string | null; gstin: string | null }, signatory: string, works: AgreementWork[]): string {
  return JSON.stringify({
    title: "Consignment agreement",
    reference: a.reference,
    gallery: { ...gallery, signatory },
    party: { name: a.party_name, address: a.party_address },
    works: works.map((w) => ({
      inventory_no: w.inventory_no,
      description: [w.artist, w.title, w.year_made, w.medium, sizeText(w), w.edition_size > 1 && `edition of ${w.edition_size}`].filter(Boolean).join(", "),
      agreed_price_minor: w.agreed_price_minor,
      share_bps: w.artist_share_bps ?? a.artist_share_bps,
    })),
    clauses: [...fixedClauses(a), ...a.terms.clauses],
  });
}

function sizeText(w: AgreementWork): string | false {
  const sides = [w.height_mm, w.width_mm, w.depth_mm].filter((n): n is number => Boolean(n));
  return sides.length > 1 && `${sides.map((n) => n / 10).join(" × ")} cm`;
}

export const sha256 = (text: string) => createHash("sha256").update(text).digest();

/** The unguessable part of a signing link, made again when needed, so no link is stored. A new version makes a new link. */
export const signingSeal = (key: Buffer, id: string, version: number) => createHmac("sha256", key).update(`consignment-signing:${id}:${version}`).digest("base64url").slice(0, 32);

export function sealMatches(expected: string, given: string): boolean {
  const [a, b] = [Buffer.from(expected), Buffer.from(given)];
  return a.length === b.length && timingSafeEqual(a, b);
}
