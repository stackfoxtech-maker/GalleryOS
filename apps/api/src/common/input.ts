import { invalid } from "./problem.js";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Trimmed text up to `max` characters, line breaks as \n (browsers send \r\n); empty means null unless `required`. */
export function text(field: string, value: unknown, max: number, required = false): string | null {
  if (value !== undefined && value !== null && typeof value !== "string") invalid(`${field} must be text`);
  const trimmed = value?.replace(/\r\n?/g, "\n").trim() ?? "";
  if (!trimmed) return required ? invalid(`${field} is required`) : null;
  if (trimmed.length > max) invalid(`${field} must be at most ${max} characters`);
  return trimmed;
}

export function uuid(field: string, value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) invalid(`${field} must be a UUID`);
  return value.toLowerCase();
}

/** A whole number from min to max; empty means null unless `required`. */
/** The ids of ticked works, each once; a page of the list at most. */
export function several(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 50) invalid("ids must be a list of 1 to 50");
  return [...new Set((value as unknown[]).map((v) => uuid("ids", v)))];
}

export function int(field: string, value: unknown, min: number, max: number, required = false): number | null {
  if (value === undefined || value === null || value === "") return required ? invalid(`${field} is required`) : null;
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < min || n > max) invalid(`${field} must be a whole number from ${min} to ${max}`);
  return n;
}

export function oneOf<T extends string>(field: string, value: unknown, allowed: readonly T[], fallback?: T): T {
  if ((value === undefined || value === null || value === "") && fallback) return fallback;
  if (!allowed.includes(value as T)) invalid(`${field} must be one of ${allowed.join(", ")}`);
  return value as T;
}

export function email(field: string, value: unknown, required = false): string | null {
  const address = text(field, value, 254, required)?.toLowerCase() ?? null;
  if (address && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) invalid(`${field} is not an email address`);
  return address;
}

export function phone(field: string, value: unknown): string | null {
  const number = text(field, value, 30);
  if (number && !/^\+?[0-9][0-9 ()-]{5,24}$/.test(number)) invalid(`${field} must be a phone number`);
  return number;
}

/** Up to 30 short values, lower case and without repeats. */
export function list(field: string, value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 30) invalid(`${field} must be a list of up to 30 values`);
  return [...new Set(value.map((v) => text(field, v, 50)?.toLowerCase()).filter((v): v is string => Boolean(v)))];
}

export function timezone(field: string, value: unknown): string {
  const zone = text(field, value, 60) ?? "Asia/Kolkata";
  try {
    if (!/^[a-z]/i.test(zone)) throw new Error(); // "+05:30" means the opposite to Postgres
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    invalid(`${field} is not known`);
  }
  return zone;
}

/** A real calendar day, YYYY-MM-DD. */
export function calendarDay(field: string, value: unknown): string {
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  // The round trip refuses 2027-02-31, which Date may read as 3 March.
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) invalid(`${field} must be a date, as YYYY-MM-DD`);
  return value as string;
}

/** A calendar day up to today in India. */
export function pastDay(field: string, value: unknown): string {
  const chosen = calendarDay(field, value);
  if (chosen > new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format()) invalid(`${field} cannot be in the future`);
  return chosen;
}

/** A calendar day from today to `maxDays` ahead in India. */
export function day(field: string, value: unknown, maxDays = Infinity): string {
  const chosen = calendarDay(field, value);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();
  const ahead = (Date.parse(`${chosen}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  if (ahead < 0) invalid(`${field} must be today or later`);
  if (ahead > maxDays) invalid(`${field} must be within ${maxDays} days`);
  return chosen;
}
