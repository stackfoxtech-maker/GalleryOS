import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32: no I, L, O or U
const FORMAT = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/** 8 random symbols, 40 bits. Each byte picks one of 32 symbols, so every symbol is equally likely. */
export function newCode(): string {
  return Array.from(randomBytes(8), (b) => ALPHABET[b & 31]).join("");
}

/** Accepts what people type off a label: any case, hyphens, and I or L for 1 and O for 0. */
export function normalizeCode(input: string): string | null {
  const code = input.toUpperCase().replace(/-/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  return FORMAT.test(code) ? code : null;
}
