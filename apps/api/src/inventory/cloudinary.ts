import { createHash, timingSafeEqual } from "node:crypto";

export interface CloudinaryAccount {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

const sha1 = (text: string) => createHash("sha1").update(text).digest();

/** Cloudinary's API signature: parameters sorted by name as a=1&b=2, then the secret, SHA-1 in hex. */
export function signParams(params: Record<string, string | number>, secret: string): string {
  const joined = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return sha1(joined + secret).toString("hex");
}

/**
 * What the browser needs to upload one image, or a sound or video ("video" to Cloudinary), straight to Cloudinary (bible: presigned upload). "authenticated"
 * keeps the original private: it can only be fetched through a URL this server signs.
 */
export function uploadForm(account: CloudinaryAccount, publicId: string, now = Date.now(), kind: "image" | "video" = "image") {
  const params = { public_id: publicId, timestamp: Math.floor(now / 1000), type: "authenticated" };
  return {
    url: `https://api.cloudinary.com/v1_1/${account.cloudName}/${kind}/upload`,
    fields: { ...params, api_key: account.apiKey, signature: signParams(params, account.apiSecret) },
  };
}

/** The untouched original, for as long as an export lasts. */
export function downloadUrl(account: CloudinaryAccount, publicId: string, expires: Date, now = Date.now(), kind: "image" | "video" = "image"): string {
  const params = { expires_at: Math.floor(expires.getTime() / 1000), public_id: publicId, timestamp: Math.floor(now / 1000), type: "authenticated" };
  const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), signature: signParams(params, account.apiSecret), api_key: account.apiKey });
  return `https://api.cloudinary.com/v1_1/${account.cloudName}/${kind}/download?${query}`;
}

/** Cloudinary signs its upload answer over public_id and version, so the browser cannot claim an upload it did not make. */
export function verifyUpload(account: CloudinaryAccount, publicId: string, version: string, signature: string): boolean {
  const expected = Buffer.from(signParams({ public_id: publicId, version }, account.apiSecret));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Resized copies. Cloudinary leaves EXIF (GPS included) out of transformed images unless fl_keep_* is set; S-INV-04 requires it, so check on each new account. */
export const SIZES = { thumb: "c_limit,w_480/f_auto,q_auto", large: "c_limit,w_1600/f_auto,q_auto", zoom: "c_limit,h_4096,w_4096/f_auto,q_auto" } as const;

/** Cloudinary's delivery signature: the URL path after it, then the secret; SHA-1, URL-safe base64, 8 characters. */
export function deliverySignature(transformation: string, publicId: string, secret: string): string {
  return sha1(`${transformation}/${publicId}${secret}`).toString("base64url").slice(0, 8);
}

/** A signed delivery URL for a private image: the signature covers the transformation, so only these sizes exist. */
export function imageUrl(account: CloudinaryAccount, publicId: string, size: keyof typeof SIZES): string {
  const transformation = SIZES[size];
  const signature = deliverySignature(transformation, publicId, account.apiSecret);
  return `https://res.cloudinary.com/${account.cloudName}/image/authenticated/s--${signature}--/${transformation}/${publicId}`;
}

const FILES = { video: "c_limit,w_1280/f_mp4,q_auto", audio: "f_mp3,q_auto" } as const;

/** A signed delivery URL for the gallery's own video or voice note, in a form every phone plays. */
export function fileUrl(account: CloudinaryAccount, publicId: string, kind: keyof typeof FILES): string {
  const transformation = FILES[kind];
  return `https://res.cloudinary.com/${account.cloudName}/video/authenticated/s--${deliverySignature(transformation, publicId, account.apiSecret)}--/${transformation}/${publicId}`;
}
