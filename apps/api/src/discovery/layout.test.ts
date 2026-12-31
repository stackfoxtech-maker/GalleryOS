import assert from "node:assert/strict";
import { test } from "node:test";
import { due, FIRST, order, readLink, type Slide } from "./layout.js";

test("modules keep the editor's order, and a new one is not lost", () => {
  assert.deepEqual(order(FIRST), ["H2", "H3", "H4", "H5", "H6", "H7", "H11"]);
  assert.deepEqual(order({ ...FIRST, modules: [{ id: "H7", hidden: false }, { id: "H2", hidden: true }] }), ["H7", "H3", "H4", "H5", "H6", "H11"]);
  assert.deepEqual(order({ ...FIRST, modules: [{ id: "H99" as never, hidden: false }] }).includes("H99" as never), false);
});

test("a slide shows inside its days and in its city", () => {
  const slide: Slide = { type: "show", id: "1", slug: "a", name: "A", headline: null, city: null, from: null, until: null };
  const at = new Date("2027-01-05T10:00:00Z");
  assert.ok(due(slide, at, null));
  assert.ok(due({ ...slide, from: "2027-01-05T10:00:00Z" }, at, null));
  assert.ok(!due({ ...slide, from: "2027-01-05T10:00:01Z" }, at, null));
  assert.ok(!due({ ...slide, until: "2027-01-05T10:00:00Z" }, at, null));
  assert.ok(!due({ ...slide, city: "Pune" }, at, null) && !due({ ...slide, city: "Pune" }, at, "mumbai") && due({ ...slide, city: "Pune" }, at, "pune"));
});

test("links from the address bar are understood, others refused", () => {
  assert.deepEqual(readLink("https://galleryos.in/show/monsoon-2027?from=x"), { type: "show", slug: "monsoon-2027" });
  assert.deepEqual(readLink(" /g/red/ "), { type: "gallery", slug: "red" });
  assert.deepEqual(readLink("artwork/x"), { type: "work", slug: "x" });
  for (const bad of ["", "red", "/artist/asha", "/g/", "/g/Red", "/show/a/b"]) assert.equal(readLink(bad), null, bad);
});
