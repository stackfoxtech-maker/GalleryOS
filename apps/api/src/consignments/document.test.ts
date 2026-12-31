import assert from "node:assert/strict";
import { test } from "node:test";
import { fixedClauses, sealMatches, signingSeal, writeDocument, type Agreement } from "./document.js";

const agreement: Agreement = {
  reference: "CSG-0001", party_name: "Asha Rao", party_address: null, starts_on: "2027-01-01", ends_on: "2027-12-31", artist_share_bps: 5250,
  terms: { discount: "shared", return_days: 7, pay_days: 30, clauses: [{ title: "Law", text: "India" }] },
};

test("the money clauses say what the terms say", () => {
  const text = (a: Agreement) => fixedClauses(a).map((c) => c.text).join(" ");
  assert.match(text(agreement), /from 1 January 2027 to 31 December 2027/);
  assert.match(text(agreement), /receives 52\.5%.*bear a discount in proportion.*within 30 days after the buyer has paid in full and 7 days for a return/);
  const other = text({ ...agreement, ends_on: null, terms: { ...agreement.terms, discount: "gallery", return_days: 0, pay_days: 0 } });
  assert.match(other, /until one side ends it.*bears any discount alone.*pays at once after the buyer has paid in full, with/);
});

test("the document lists each work with its own share", () => {
  const work = { inventory_no: "A-1", artist: "Asha Rao", title: "Rain", year_made: 2021, medium: null, height_mm: 905, width_mm: 600, depth_mm: null, edition_size: 1, agreed_price_minor: 100, artist_share_bps: null };
  const doc = JSON.parse(writeDocument(agreement, { name: "G", address: null, gstin: null }, "Meera", [work, { ...work, artist_share_bps: 6000, edition_size: 5 }]));
  assert.equal(doc.works[0].description, "Asha Rao, Rain, 2021, 90.5 × 60 cm");
  assert.deepEqual(doc.works.map((w: { share_bps: number }) => w.share_bps), [5250, 6000]);
  assert.match(doc.works[1].description, /edition of 5$/);
  assert.equal(doc.clauses.at(-1).title, "Law");
});

test("a signing link is for one version of one agreement", () => {
  const key = Buffer.alloc(32, 1);
  const seal = signingSeal(key, "a", 1);
  assert.ok(seal.length === 32 && sealMatches(seal, seal));
  for (const other of [signingSeal(key, "a", 2), signingSeal(key, "b", 1), signingSeal(Buffer.alloc(32), "a", 1), "", seal.slice(1)]) assert.ok(!sealMatches(seal, other));
});
