import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, GRIEVANCES, mentions, pageTarget, REASONS, suspicious } from "./rules.js";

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

test("a complaint has the clock of the reason it is moderated for, or a shorter one", () => {
  for (const g of Object.values(GRIEVANCES)) if (g.reason) assert.ok(g.minutes <= REASONS[g.reason].minutes, g.label);
});

test("an address names content on this site only", () => {
  const site = "https://gallery.example";
  assert.deepEqual(pageTarget("https://gallery.example/artwork/blue-1?via=x", site), { type: "artwork", key: "blue-1" });
  assert.deepEqual(pageTarget("/g/studio-one/works", site), { type: "gallery", key: "studio-one" });
  const id = "01a2ca7f-0a62-71fc-99c1-9171b35aef6d";
  assert.deepEqual(pageTarget(`${site}/p/${id}#c-${id}`, site), { type: "comment", key: id });
  for (const other of ["https://evil.example/artwork/blue-1", "https://gallery.example/", "https://gallery.example/about/x", "javascript:alert(1)", "https://[", "/constructor/x"]) assert.equal(pageTarget(other, site), null, other);
});
