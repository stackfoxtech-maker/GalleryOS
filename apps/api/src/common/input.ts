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
