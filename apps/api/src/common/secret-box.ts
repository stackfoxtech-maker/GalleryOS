import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Field encryption for tax ids (AES-256-GCM). `owner` ties a value to its gallery, so a copied row does not open elsewhere. */
export function seal(key: Buffer, owner: string, value: string | Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(owner));
  const body = Buffer.concat([cipher.update(Buffer.from(value as string)), cipher.final()]);
  return Buffer.concat([Buffer.of(1), iv, cipher.getAuthTag(), body]); // 1: format version, for key rotation
}

export function openBytes(key: Buffer, owner: string, sealed: Buffer): Buffer {
  if (sealed[0] !== 1) throw new Error("unknown sealed format");
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(1, 13)).setAAD(Buffer.from(owner)).setAuthTag(sealed.subarray(13, 29));
  return Buffer.concat([decipher.update(sealed.subarray(29)), decipher.final()]);
}

export const open = (key: Buffer, owner: string, sealed: Buffer): string => openBytes(key, owner, sealed).toString("utf8");
