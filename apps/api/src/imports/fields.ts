import { HttpException } from "@nestjs/common";
import type { ContactInput } from "../crm/contacts.service.js";
import { contact } from "../crm/contacts.controller.js";
import type { ArtworkInput } from "../inventory/artworks.service.js";
import { STYLES, SUBJECTS } from "../inventory/artworks.service.js";
import { artwork } from "../inventory/inventory.controller.js";

export type Mapping = Record<string, number>;
export interface Options {
  /** What sizes without a unit are in. */
  unit: "cm" | "mm" | "in";
  /** The availability of rows that give none. */
  status: "available" | "draft";
}

interface Field {
  key: string;
  label: string;
  /** Header names that mean this, in lower case: ours, and those in Artlogic, ArtCloud and Artwork Archive exports. */
  names: string[];
  required?: boolean;
  /** Only for people with this permission. */
  needs?: string;
}

export const FIELDS: Record<"works" | "contacts", Field[]> = {
  works: [
    { key: "title", label: "Title", names: ["title", "artwork title", "piece name", "name", "work"], required: true },
    { key: "artist", label: "Artist", names: ["artist", "artist name", "maker", "creator"], required: true },
    { key: "inventory_no", label: "Inventory number", names: ["inventory number", "inventory no", "inventory no.", "inventory", "stock number", "stock no", "sku", "ref", "reference", "id"] },
    { key: "year_made", label: "Year", names: ["year", "date", "year made", "creation date", "year created"] },
    { key: "medium", label: "Medium", names: ["medium", "media", "materials", "medium and support"] },
    { key: "category", label: "Kind of work", names: ["category", "type", "object type", "classification"] },
    { key: "style", label: "Style", names: ["style", "movement"] },
    { key: "subject", label: "Subject", names: ["subject", "subject matter"] },
    { key: "dimensions", label: "Size in one column", names: ["dimensions", "size", "dimensions (cm)", "size (cm)"] },
    { key: "height", label: "Height", names: ["height", "h", "height (cm)", "height cm"] },
    { key: "width", label: "Width", names: ["width", "w", "width (cm)", "width cm"] },
    { key: "depth", label: "Depth", names: ["depth", "d", "depth (cm)", "depth cm"] },
    { key: "framed", label: "Framed size in one column", names: ["framed size", "framed dimensions", "framed", "framed size (cm)", "framed dimensions (cm)"] },
    { key: "edition_size", label: "Edition size", names: ["edition size", "edition", "edition of"] },
    { key: "status", label: "Availability", names: ["status", "availability", "sale status"] },
    { key: "ownership", label: "Ownership", names: ["ownership", "owner", "consigned"] },
    { key: "price", label: "Price", names: ["price", "retail price", "list price", "retail", "price (inr)", "price inr"], needs: "inventory.price.write" },
    { key: "cost", label: "Cost price", names: ["cost", "cost price", "purchase price"], needs: "inventory.cost.read" },
    { key: "about", label: "Description", names: ["description", "about", "notes", "catalogue notes"] },
    { key: "provenance", label: "Provenance", names: ["provenance", "ownership history"] },
    { key: "exhibition_history", label: "Exhibition history", names: ["exhibition history", "exhibitions", "exhibited"] },
    { key: "image", label: "Image file name", names: ["image", "image file", "image filename", "image file name", "photo", "file name"] },
  ],
  contacts: [
    { key: "full_name", label: "Name", names: ["name", "full name", "contact name", "display name", "contact"] },
    { key: "first_name", label: "First name", names: ["first name", "given name", "firstname"] },
    { key: "last_name", label: "Last name", names: ["last name", "surname", "family name", "lastname"] },
    { key: "email", label: "Email", names: ["email", "email address", "e-mail", "email 1", "primary email"] },
    { key: "phone", label: "Phone", names: ["phone", "mobile", "phone number", "telephone", "cell"] },
    { key: "types", label: "Kind of contact", names: ["type", "contact type", "category", "kind"] },
    { key: "tags", label: "Tags", names: ["tags", "groups", "lists", "labels"] },
    { key: "interests", label: "Interests", names: ["interests", "interested in"] },
    { key: "budget_band", label: "Budget", names: ["budget", "budget band"] },
  ],
};

/** The first guess, from the header names. A column is used once. */
export function guess(kind: "works" | "contacts", columns: string[]): Mapping {
  const heads = columns.map((c) => c.toLowerCase().replace(/[_\s]+/g, " ").trim());
  const mapping: Mapping = {};
  for (const f of FIELDS[kind]) {
    const at = f.names.map((n) => heads.indexOf(n)).find((i) => i >= 0 && !Object.values(mapping).includes(i));
    if (at !== undefined) mapping[f.key] = at;
  }
  return mapping;
}

class RowError extends Error {}
const refuse = (message: string): never => {
  throw new RowError(message);
};

/** "₹2,50,000.00" or "2.5 lakh"? Only plain amounts: anything else is refused rather than guessed. */
export function paise(name: string, value: string): number | null {
  if (!value || /^(poa|on request|price on request|nfs|n\/a|-)$/i.test(value)) return null;
  const plain = value.replace(/^(₹|rs\.?|inr)\s*/i, "").replace(/\s*(\/-|inr)$/i, "").replace(/,/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) refuse(`${name} "${value}" is not an amount in rupees`);
  return Math.round(Number(plain) * 100);
}

const TO_MM = { mm: 1, cm: 10, in: 25.4 };
function mm(name: string, value: string, unit: Options["unit"]): number | null {
  if (!value) return null;
  const m = /^(\d+(?:[.,]\d+)?)\s*(mm|cm|in|inch|inches|")?$/i.exec(value);
  if (!m) return refuse(`${name} "${value}" is not a size`);
  const said = m[2]?.toLowerCase();
  const u = !said ? unit : said === "mm" || said === "cm" ? said : "in";
  return Math.round(Number(m[1]!.replace(",", ".")) * TO_MM[u]) || null;
}

/** "90 x 60 x 3 cm": height, width, depth, which is the order galleries write. */
function sizes(value: string, unit: Options["unit"]): (number | null)[] {
  if (!value) return [];
  const said = /(mm|cm|inches|inch|in|")\s*$/i.exec(value)?.[1] ?? "";
  const parts = value.slice(0, value.length - said.length).split(/\s*[x×*]\s*/i).map((p) => p.trim().replace(/\s*(mm|cm|in|")$/i, ""));
  if (parts.length < 2 || parts.length > 3) refuse(`Size "${value}" is not height × width`);
  return parts.map((p) => mm("Size", `${p}${said}`, unit));
}

const STATUS: [RegExp, string][] = [
  [/^(available|for sale|in stock|active)$/, "available"],
  [/^sold$/, "sold"],
  [/^(reserved|on hold|hold|held)$/, "reserved"],
  [/^(not for sale|nfs|gallery collection|private collection)$/, "not_for_sale"],
  [/^(on loan|loaned|loan)$/, "on_loan"],
  [/^draft$/, "draft"],
];
const CATEGORY: [RegExp, string][] = [
  [/paint/, "painting"], [/draw|sketch|watercolou?r/, "drawing"], [/sculpt|bronze/, "sculpture"], [/photo/, "photograph"], [/print|etching|lithograph|serigraph/, "print"],
  [/textile|tapestry|weav/, "textile"], [/ceramic|pottery/, "ceramic"], [/digital|video/, "digital"],
];

const stem = (w: string) => w.replace(/(ism|ist|istic)$/, "");
/** One of our words for it: "Abstraction", "Realism", "Folk", "Portraits", "Pop art". */
function oneWord(name: string, value: string, known: readonly string[]): string | null {
  const said = value.toLowerCase().split(/[^a-z]+/).filter((w) => w && w !== "and" && w !== "art").map(stem);
  if (!said.length) return null;
  const found = known.find((k) => said.every((w) => k.split("_").some((part) => w.startsWith(stem(part)) || (w.length > 2 && part.startsWith(w)))));
  return found ?? refuse(`${name} "${value}" is not one we know. Use one of ${known.map((k) => k.replaceAll("_", " ")).join(", ")}, or leave the column out`);
}

export type Checked<T> = { input: T; artist: string; image: string | null } | { error: string };
export type WorkRow = Checked<ArtworkInput>;
export type ContactRow = Checked<ContactInput>;

function attempt<T>(work: () => T): T | { error: string } {
  try {
    return work();
  } catch (e) {
    if (e instanceof RowError) return { error: e.message };
    if (e instanceof HttpException) return { error: (e.getResponse() as { detail?: string }).detail ?? e.message };
    throw e;
  }
}

const reader = (row: string[], mapping: Mapping) => (key: string) => (mapping[key] === undefined ? "" : (row[mapping[key]] ?? "").trim());

/** One row as the console's own form would send it, through the same checks, or why not. */
export function workRow(row: string[], mapping: Mapping, options: Options): WorkRow {
  const get = reader(row, mapping);
  return attempt(() => {
    const [h, w, d] = sizes(get("dimensions"), options.unit);
    const [fh, fw, fd] = sizes(get("framed"), options.unit);
    const status = get("status").toLowerCase();
    const known = status ? (STATUS.find(([re]) => re.test(status))?.[1] ?? refuse(`Availability "${get("status")}" is not one we know`)) : options.status;
    const year = /\b(1\d{3}|20\d{2})\b/.exec(get("year_made"))?.[1];
    if (get("year_made") && !year) refuse(`Year "${get("year_made")}" has no year in it`);
    const edition = /(\d+)\s*$/.exec(get("edition_size"))?.[1];
    if (get("edition_size") && !edition && !/unique/i.test(get("edition_size"))) refuse(`Edition "${get("edition_size")}" has no number in it`);
    const category = get("category").toLowerCase();
    if (!get("artist")) refuse("The artist is missing");
    if (!get("title")) refuse("The title is missing");
    const input = artwork({
      artist_id: "00000000-0000-0000-0000-000000000000", // set once the artist is known
      inventory_no: get("inventory_no"),
      title: get("title"),
      year_made: year,
      medium: get("medium"),
      about: get("about"),
      category: CATEGORY.find(([re]) => re.test(category || get("medium").toLowerCase()))?.[1] ?? "other",
      style: oneWord("Style", get("style"), STYLES),
      subject: oneWord("Subject", get("subject"), SUBJECTS),
      height_mm: mm("Height", get("height"), options.unit) ?? h,
      width_mm: mm("Width", get("width"), options.unit) ?? w,
      depth_mm: mm("Depth", get("depth"), options.unit) ?? d,
      framed_height_mm: fh,
      framed_width_mm: fw,
      framed_depth_mm: fd,
      provenance: get("provenance"),
      exhibition_history: get("exhibition_history"),
      edition_size: edition ?? 1,
      status: known,
      ownership: /consign|^yes$/i.test(get("ownership")) ? "consigned" : /loan/i.test(get("ownership")) ? "loan_in" : "owned",
      retail_price_minor: paise("Price", get("price")),
      cost_price_minor: paise("Cost price", get("cost")),
    });
    if (get("artist").length > 200) refuse("The artist's name is too long");
    return { input, artist: get("artist").replace(/\s+/g, " "), image: get("image").split(/[\\/]/).pop() || null };
  });
}

const TYPE: [RegExp, string][] = [
  [/collect|client|buyer|customer/, "collector"], [/design|architect/, "designer"], [/museum|institut|foundation/, "institution"], [/press|journal|media/, "press"], [/vendor|supplier|framer/, "vendor"],
];

export function contactRow(row: string[], mapping: Mapping): ContactRow {
  const get = reader(row, mapping);
  const words = (key: string) => get(key).split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
  return attempt(() => {
    const name = get("full_name") || [get("first_name"), get("last_name")].filter(Boolean).join(" ");
    if (!name) refuse("The name is missing");
    const types = [...new Set(words("types").map((t) => TYPE.find(([re]) => re.test(t.toLowerCase()))?.[1] ?? refuse(`Kind "${t}" is not one we know`)))];
    const input = contact({
      full_name: name, email: get("email"), phone: get("phone"), types: types.length ? types : ["collector"],
      tags: words("tags"), interests: words("interests"), budget_band: get("budget_band"),
    });
    return { input, artist: "", image: null };
  });
}
