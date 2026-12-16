import assert from "node:assert/strict";
import { createCipheriv, randomBytes } from "node:crypto";
import { test } from "node:test";
import { cmac, readSun, sdmLayout, sunMac, tagKeys } from "./sdm.js";

const hex = (s: string) => Buffer.from(s, "hex");

/** What a tag set up with these keys sends on a tap. */
function tap(metaKey: Buffer, fileKey: Buffer, uid: Buffer, counter: number) {
  const picc = Buffer.concat([Buffer.from([0xc7]), uid, Buffer.from([counter & 0xff, counter >> 8, counter >> 16]), randomBytes(5)]);
  const cipher = createCipheriv("aes-128-cbc", metaKey, Buffer.alloc(16)).setAutoPadding(false);
  const e = Buffer.concat([cipher.update(picc), cipher.final()]).toString("hex").toUpperCase();
  return { e, c: sunMac(fileKey, uid, counter).toString("hex").toUpperCase() };
}

test("AES-CMAC matches RFC 4493", () => {
  const key = hex("2b7e151628aed2a6abf7158809cf4f3c");
  assert.equal(cmac(key, Buffer.alloc(0)).toString("hex"), "bb1d6929e95937287fa37d129b756746");
  assert.equal(cmac(key, hex("6bc1bee22e409f96e93d7e117393172a")).toString("hex"), "070a16b46b4d4144f79bdd9dd04a287c");
  assert.equal(
    cmac(key, hex("6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411")).toString("hex"),
    "dfa66747de9ae63030ca32611497c827",
  );
});

test("reads NXP's AN12196 example tap", () => {
  const zero = Buffer.alloc(16);
  const read = readSun("EF963FF7828658A599F3041510671E88", "94EED9EE65337086", zero, () => zero);
  assert.equal(read?.uid.toString("hex"), "04de5f1eacc040");
  assert.equal(read?.counter, 61);
});

test("accepts a tap made with the derived keys and refuses tampered ones", () => {
  const master = randomBytes(32);
  const uid = hex("04A1B2C3D4E5F6");
  const keys = tagKeys(master, "8P1R3GG8");
  const { e, c } = tap(keys.meta, keys.file(uid), uid, 70000);
  assert.deepEqual(readSun(e, c, keys.meta, keys.file), { uid, counter: 70000 });

  const flipped = (s: string) => (s[0] === "0" ? "1" : "0") + s.slice(1);
  assert.equal(readSun(e, flipped(c), keys.meta, keys.file), null, "wrong MAC");
  assert.equal(readSun(flipped(e), c, keys.meta, keys.file), null, "altered data");
  const other = tagKeys(master, "AAAA2222");
  assert.equal(readSun(e, c, other.meta, other.file), null, "a tag moved to another link");
  assert.equal(readSun(e, "zz", keys.meta, keys.file), null, "malformed");
  assert.equal(readSun(undefined, c, keys.meta, keys.file), null, "missing");
});

test("each tag gets its own MAC key and tag key, from the same master", () => {
  const master = randomBytes(32);
  const keys = tagKeys(master, "8P1R3GG8");
  const [a, b] = [hex("04A1B2C3D4E5F6"), hex("04A1B2C3D4E5F7")];
  assert.notDeepEqual(keys.file(a), keys.file(b));
  assert.notDeepEqual(keys.app(a), keys.app(b));
  assert.notDeepEqual(keys.meta, tagKeys(master, "AAAA2222").meta);
});

test("places e and c where the URL puts them", () => {
  const layout = sdmLayout("https://artwall.example", "8P1R3GG8");
  const file = Buffer.concat([Buffer.alloc(7), Buffer.from(layout.url.slice("https://".length))]);
  assert.equal(file.subarray(layout.picc_data_offset - 3, layout.picc_data_offset).toString(), "&e=");
  assert.equal(file.subarray(layout.sdm_mac_offset - 3, layout.sdm_mac_offset).toString(), "&c=");
  assert.equal(layout.uri_prefix, 4);
});
