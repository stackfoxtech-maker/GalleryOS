import assert from "node:assert/strict";
import { test } from "node:test";
import { rail } from "./rails.js";
import { categoryOf, cityOf } from "./words.js";

const w = (slug: string, gallery: string, artist: string) => ({ slug, gallery_slug: gallery, artist_slug: artist });

test("a rail takes two per gallery and two per artist, in order", () => {
  const picked = rail([w("1", "g1", "a1"), w("2", "g1", "a2"), w("3", "g1", "a3"), w("4", "g2", "a1"), w("5", "g3", "a1"), w("6", "g3", "a4")], new Set());
  assert.deepEqual(picked?.map((p) => p.slug), ["1", "2", "4", "6"]);
});

test("no work shows twice, and a rail that is too short takes nothing", () => {
  const taken = new Set(["1"]);
  assert.equal(rail([w("1", "g1", "a1"), w("2", "g2", "a2"), w("3", "g3", "a3"), w("4", "g4", "a4")], taken), null);
  assert.deepEqual([...taken], ["1"]);
  assert.equal(rail(Array.from({ length: 30 }, (_, i) => w(`x${i}`, `g${i}`, `a${i}`)), taken)?.length, 12);
  assert.equal(taken.size, 13);
});

test("Hindi and older words find the same things", () => {
  assert.equal(categoryOf(" मूर्ति "), "sculpture");
  assert.equal(categoryOf("Photos"), "photograph");
  assert.equal(categoryOf("oil lamp"), null);
  assert.equal(cityOf("Calcutta"), "kolkata");
  assert.equal(cityOf("Jaipur"), "Jaipur");
});
