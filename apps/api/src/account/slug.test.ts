import assert from "node:assert/strict";
import { test } from "node:test";
import { slugify, withSuffix } from "./slug.js";

test("slugify keeps letters and digits and joins words with hyphens", () => {
  assert.equal(slugify("Chemould Prescott Road"), "chemould-prescott-road");
  assert.equal(slugify("  Galerie Mirchandani + Steinrücke "), "galerie-mirchandani-steinrucke");
  assert.equal(slugify("Gallery 47, Mumbai!"), "gallery-47-mumbai");
});

test("slugify falls back when nothing is left", () => {
  assert.equal(slugify("गैलरी"), "gallery");
  assert.equal(slugify("---"), "gallery");
});

test("slugify caps the length without a trailing hyphen", () => {
  const slug = slugify(`${"a".repeat(39)} b`);
  assert.ok(slug.length <= 40);
  assert.ok(!slug.endsWith("-"));
});

test("withSuffix adds four characters and stays within 40", () => {
  assert.match(withSuffix("chemould"), /^chemould-[a-z2-9]{4}$/);
  assert.ok(withSuffix("a".repeat(40)).length <= 40);
  assert.match(withSuffix(`${"a".repeat(34)}-bcde`), /^a{34}-[a-z2-9]{4}$/); // cut at a word break, still one hyphen
});
