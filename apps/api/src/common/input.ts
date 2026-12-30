import { invalid } from "./problem.js";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Trimmed text up to `max` characters; empty means null unless `required`. */
export function text(field: string, value: unknown, max: number, required = false): string | null {
  if (value !== undefined && value !== null && typeof value !== "string") invalid(`${field} must be text`);
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return required ? invalid(`${field} is required`) : null;
  if (trimmed.length > max) invalid(`${field} must be at most ${max} characters`);
  return trimmed;
}

export function uuid(field: string, value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) invalid(`${field} must be a UUID`);
  return value.toLowerCase();
}
