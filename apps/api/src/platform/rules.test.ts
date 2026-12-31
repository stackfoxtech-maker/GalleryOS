import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { openBytes, seal } from "../common/secret-box.js";
import { fileType, missingDocuments, onDomain } from "./rules.js";

test("each level asks for its own documents", () => {
  assert.deepEqual(missingDocuments(2, []), ["a business registration", "a proof of address"]);
  assert.deepEqual(missingDocuments(2, ["udyam", "address"]), []);
  assert.deepEqual(missingDocuments(3, ["bank", "gstin"]), ["the signed seller terms"]);
});

test("a file is what its bytes say, not its name", () => {
  assert.equal(fileType(Buffer.from("%PDF-1.7 x")), "application/pdf");
  assert.equal(fileType(Buffer.from("<html><script>")), null);
  assert.equal(fileType(Buffer.of(0xff, 0xd8, 0xff, 0xe0)), "image/jpeg");
});

test("a sealed document opens byte for byte, and only for its own gallery", () => {
  const key = randomBytes(32);
  const file = Buffer.of(0x25, 0x00, 0xff, 0xfe, 0x80);
  assert.deepEqual(openBytes(key, "a", seal(key, "a", file)), file);
  assert.throws(() => openBytes(key, "b", seal(key, "a", file)));
});

test("an email proves a website only when it is on that very address", () => {
  assert.equal(onDomain("Asha@Gallery.example", "https://www.gallery.example/about"), true);
  assert.equal(onDomain("asha@gallery.example.evil.example", "https://gallery.example"), false);
  assert.equal(onDomain("asha@wixsite.example", "https://gallery.wixsite.example"), false);
  assert.equal(onDomain("asha@gmail.com", null), false);
  assert.equal(onDomain(null, "https://gallery.example"), false);
});
