import assert from "node:assert/strict";
import { test } from "node:test";
import { newCode, normalizeCode } from "./code.js";

test("new codes are 8 Crockford base32 symbols and survive normalizing", () => {
  for (let i = 0; i < 1000; i++) {
    const code = newCode();
    assert.match(code, /^[0-9A-HJKMNP-TV-Z]{8}$/);
    assert.equal(normalizeCode(code), code);
  }
});

test("typed codes are forgiven, not guessed", () => {
  assert.equal(normalizeCode("abcd-efgh"), "ABCDEFGH");
  assert.equal(normalizeCode("oilo2345"), "01102345");
  assert.equal(normalizeCode("ABCDEFGU"), null);
  assert.equal(normalizeCode("ABC"), null);
  assert.equal(normalizeCode("ABCDEFGH1"), null);
});
