import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, mentions, REASONS, suspicious } from "./rules.js";

test("legal clocks are the shortest and come first", () => {
  assert.equal(REASONS.intimate.minutes, 120);
  assert.equal(REASONS.illegal.minutes, 180);
  for (const r of Object.values(REASONS)) assert.equal(r.severity === 1, r.minutes <= 180);
});

test("links from a new account, or many links, wait for a person", () => {
  assert.equal(suspicious("Lovely work", 0), false);
  assert.equal(suspicious("Look at www.example.com", 0), true);
  assert.equal(suspicious("cheap-art.shop has it", 3), true);
  assert.equal(suspicious("Look at www.example.com", 30), false);
  assert.equal(suspicious("https://a.com https://b.com", 30), true);
  assert.equal(suspicious("Oil on canvas, 60.5 x 40 cm. Is it framed?", 0), false);
});

test("mentions are gallery addresses, once each, and never emails", () => {
  assert.deepEqual(mentions("@gallery-one hello (@two-two) @gallery-one me@site.com @X"), ["gallery-one", "two-two"]);
  assert.deepEqual(mentions("nothing"), []);
});

test("only posts and works can be labelled or left out of lists", () => {
  assert.deepEqual(allowed("comment"), ["remove", "dismiss"]);
  assert.ok(allowed("artwork").includes("label"));
});
