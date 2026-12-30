import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { open, seal } from "./secret-box.js";

test("a sealed value opens only with its key and gallery, unchanged", () => {
  const key = randomBytes(32);
  const sealed = seal(key, "gallery-a", "ABCDE1234F");
  assert.equal(open(key, "gallery-a", sealed), "ABCDE1234F");
  assert.ok(!sealed.includes("ABCDE1234F"));
  assert.notDeepEqual(seal(key, "gallery-a", "ABCDE1234F"), sealed);
  assert.throws(() => open(key, "gallery-b", sealed));
  assert.throws(() => open(randomBytes(32), "gallery-a", sealed));
  sealed[sealed.length - 1]! ^= 1;
  assert.throws(() => open(key, "gallery-a", sealed));
});
