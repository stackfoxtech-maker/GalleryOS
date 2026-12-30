import assert from "node:assert/strict";
import { test } from "node:test";
import { validGstin, validPan } from "./tax-ids.js";

test("accepts published GSTINs", () => {
  assert.ok(validGstin("27AAPFU0939F1ZV"));
  assert.ok(validGstin("29AAGCB7383J1Z4"));
});

test("refuses a wrong check character, state code or shape", () => {
  assert.ok(!validGstin("27AAPFU0939F1ZW"));
  assert.ok(!validGstin("00AAPFU0939F1ZV"));
  assert.ok(!validGstin("27aapfu0939f1zv"));
  assert.ok(!validGstin("27AAPFU0939F1Z"));
});

test("PAN shape", () => {
  assert.ok(validPan("AAPFU0939F"));
  assert.ok(!validPan("AAPFU0939"));
  assert.ok(!validPan("1APFU0939F"));
});
