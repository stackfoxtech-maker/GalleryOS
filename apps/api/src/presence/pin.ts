import { invalid } from "../common/problem.js";

/** Where a place is on the map (LST-012). */
export interface Pin {
  lat: number;
  lng: number;
}

const N = "(-?\\d{1,3}(?:\\.\\d+)?)";
/** "18.5204, 73.8567", or an address copied from Google Maps: the place itself first, then the middle of the picture. */
const FORMS = [`^${N}\\s*,\\s*${N}$`, `!3d${N}!4d${N}`, `[?&](?:q|query|ll|destination)=${N},\\+?${N}`, `/@${N},${N}`].map((f) => new RegExp(f));

export function parsePin(value: unknown): Pin | null {
  const typed = typeof value === "string" ? value.trim().slice(0, 2000) : "";
  if (!typed) return null;
  const found = FORMS.map((f) => f.exec(typed.replace(/%2C/gi, ","))).find(Boolean);
  const [lat, lng] = found ? [Number(found[1]), Number(found[2])] : [NaN, NaN];
  if (!(Math.abs(lat!) <= 90 && Math.abs(lng!) <= 180)) invalid("The map pin must be two numbers, such as 18.520430, 73.856744, or a long Google Maps link");
  return { lat: Number(lat!.toFixed(6)), lng: Number(lng!.toFixed(6)) };
}

/** South, west, north and east of the part of the map someone looks at. */
export type Area = [number, number, number, number];

export function parseArea(value: unknown): Area | null {
  if (value === undefined || value === "") return null;
  const n = String(value).split(",").map((v) => (v.trim() ? Number(v) : NaN));
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v)) || n[0]! > n[2]!) invalid("area must be south,west,north,east");
  return n as Area;
}
