// NTAG 424 DNA secure tap messages ("SUN", NXP AN12196). On every tap the tag puts its UID and tap counter,
// encrypted, in `e` and a MAC over them in `c`. Only the holder of the keys can check or forge them.
import { createCipheriv, createDecipheriv, createHmac, timingSafeEqual } from "node:crypto";

const ZERO_IV = Buffer.alloc(16);
const HEX = (bytes: number) => new RegExp(`^[0-9A-Fa-f]{${bytes * 2}}$`);
const E_FORMAT = HEX(16);
const C_FORMAT = HEX(8);

/** AES-CMAC (RFC 4493). */
export function cmac(key: Buffer, message: Buffer): Buffer {
  const encrypt = (data: Buffer) => {
    const cipher = createCipheriv("aes-128-cbc", key, ZERO_IV).setAutoPadding(false);
    return Buffer.concat([cipher.update(data), cipher.final()]);
  };
  const double = (block: Buffer) => {
    const shifted = (BigInt(`0x${block.toString("hex")}`) << 1n) & ((1n << 128n) - 1n);
    const out = Buffer.from(shifted.toString(16).padStart(32, "0"), "hex");
    if (block.readUInt8(0) & 0x80) out.writeUInt8(out.readUInt8(15) ^ 0x87, 15);
    return out;
  };
  const k1 = double(encrypt(Buffer.alloc(16)));
  const blocks = Math.max(1, Math.ceil(message.length / 16));
  const complete = message.length > 0 && message.length % 16 === 0;
  const last = Buffer.alloc(16);
  message.copy(last, 0, (blocks - 1) * 16);
  if (!complete) last[message.length - (blocks - 1) * 16] = 0x80;
  const subkey = complete ? k1 : double(k1);
  for (let i = 0; i < 16; i++) last.writeUInt8(last.readUInt8(i) ^ subkey.readUInt8(i), i);
  return encrypt(Buffer.concat([message.subarray(0, (blocks - 1) * 16), last])).subarray(-16);
}

/** The 8-byte MAC a tag sends for this UID and counter, when the MAC covers no file data. */
export function sunMac(fileKey: Buffer, uid: Buffer, counter: number): Buffer {
  const counterBytes = Buffer.from([counter & 0xff, (counter >> 8) & 0xff, (counter >> 16) & 0xff]);
  const sessionKey = cmac(fileKey, Buffer.concat([Buffer.from("3CC300010080", "hex"), uid, counterBytes]));
  const full = cmac(sessionKey, Buffer.alloc(0));
  return Buffer.from([1, 3, 5, 7, 9, 11, 13, 15].map((i) => full.readUInt8(i)));
}

export interface SunTap {
  uid: Buffer;
  counter: number;
}

/**
 * Checks a tap's `e` and `c` and returns the tag's UID and counter, or null if they are malformed or the MAC
 * is wrong. Whether the counter went up is for the caller to check against the last one seen.
 */
export function readSun(e: unknown, c: unknown, metaKey: Buffer, fileKey: (uid: Buffer) => Buffer): SunTap | null {
  if (typeof e !== "string" || typeof c !== "string" || !E_FORMAT.test(e) || !C_FORMAT.test(c)) return null;
  const decipher = createDecipheriv("aes-128-cbc", metaKey, ZERO_IV).setAutoPadding(false);
  const picc = Buffer.concat([decipher.update(Buffer.from(e, "hex")), decipher.final()]);
  if (picc[0] !== 0xc7) return null; // UID and counter both mirrored, 7-byte UID
  const uid = picc.subarray(1, 8);
  const counter = picc.readUIntLE(8, 3);
  return timingSafeEqual(sunMac(fileKey(uid), uid, counter), Buffer.from(c, "hex")) ? { uid, counter } : null;
}

/**
 * A tag's AES keys, derived from the master key, so none are stored. The read key is shared by the tags of one
 * short link; the MAC key and the tag's own master key are unique to each tag, so a cloned tag forges no other.
 */
export function tagKeys(master: Buffer, code: string) {
  const derive = (label: string) => createHmac("sha256", master).update(label).digest().subarray(0, 16);
  const id = (uid: Buffer) => uid.toString("hex").toUpperCase();
  return {
    meta: derive(`sdm-meta:${code}`),
    file: (uid: Buffer) => derive(`sdm-file:${code}:${id(uid)}`),
    app: (uid: Buffer) => derive(`app:${code}:${id(uid)}`),
  };
}

/**
 * Where the tag puts `e` and `c` in its NDEF file: a 2-byte length, a short URI record header (D1 01 len 55)
 * and a 1-byte URI prefix code come before the rest of the URL.
 */
export function sdmLayout(baseUrl: string, code: string) {
  const prefix = baseUrl.startsWith("https://") ? "https://" : "http://";
  const url = `${baseUrl}/s/${code}?src=nfc&e=${"0".repeat(32)}&c=${"0".repeat(16)}`;
  const rest = url.slice(prefix.length);
  const header = 7;
  const macOffset = header + rest.indexOf("&c=") + 3;
  return {
    url,
    uri_prefix: prefix === "https://" ? 4 : 3,
    picc_data_offset: header + rest.indexOf("&e=") + 3,
    sdm_mac_input_offset: macOffset, // equal to the MAC offset: the MAC covers no file data
    sdm_mac_offset: macOffset,
  };
}
