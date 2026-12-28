import assert from "node:assert/strict";
import { test } from "node:test";
import { uuidv7 } from "./uuid.js";

test("uuidv7 has version 7, variant 10 and the current time", () => {
  const before = Date.now();
  const id = uuidv7();
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const ms = parseInt(id.replace(/-/g, "").slice(0, 12), 16);
  assert.ok(ms >= before && ms <= Date.now());
});

test("uuidv7 values made later sort later", () => {
  const a = uuidv7();
  const start = Date.now();
  while (Date.now() === start); // next millisecond
  assert.ok(uuidv7() > a);
});
