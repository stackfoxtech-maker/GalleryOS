import assert from "node:assert/strict";
import { test } from "node:test";
import { priceOf, problemsFor, sharingSeal, warningsFor, writeQuick, type PriceOptions, type SourceWork } from "./document.js";

const work: SourceWork = {
  id: "1", inventory_no: "GOS-1", artist: "Asha Rao", artist_bio: "Born in Pune", birth_year: 1980, title: "Monsoon", year_made: 2024, medium: "Oil", about: "Rain", height_mm: 900, width_mm: 600, depth_mm: null,
  edition_size: 1, copy: null, status: "available", retail_price_minor: 1_234_500, currency: "INR", price_visibility: "public", picture: "k", credit: null,
};
const retail: PriceOptions = { prices: "retail", trade_bps: 0, currency: null, rate: null };

test("a price is written only for those who may read it", () => {
  const p = (w: Partial<SourceWork>, named = false, o = retail, kind: "price_list" | "checklist" = "price_list") => priceOf({ ...work, ...w }, o, named, kind);
  assert.deepEqual(p({}), { minor: 1_234_500, currency: "INR", note: null });
  assert.deepEqual(p({ price_visibility: "on_request" }), { label: "Price on request" });
  assert.deepEqual(p({ price_visibility: "on_request" }, true), { minor: 1_234_500, currency: "INR", note: null });
  assert.deepEqual(p({ price_visibility: "band" }), { label: "Price on request" });
  assert.deepEqual(p({ price_visibility: "hidden" }, true), { label: "Price on request" });
  assert.deepEqual(p({ retail_price_minor: null }, true), { label: "Price on request" });
  assert.deepEqual(p({ status: "sold" }, true), { label: "Sold" });
  assert.deepEqual(p({ status: "sold" }, true, retail, "checklist"), { minor: 1_234_500, currency: "INR", note: "Sold" });
  assert.deepEqual(p({ status: "on_hold" }), { minor: 1_234_500, currency: "INR", note: "On hold" });
});

test("trade prices and other currencies come out whole", () => {
  assert.deepEqual(priceOf(work, { ...retail, prices: "trade", trade_bps: 1250 }, true, "price_list"), { minor: 1_080_200, currency: "INR", note: null }); // 10,801.875
  assert.deepEqual(priceOf(work, { ...retail, currency: "USD", rate: 84.5 }, true, "price_list"), { minor: 14_600, currency: "USD", note: null }); // 146.09
  assert.deepEqual(priceOf({ ...work, currency: "USD" }, { ...retail, currency: "USD", rate: 84.5 }, true, "price_list"), { minor: 1_234_500, currency: "USD", note: null });
});

test("the sender hears what has changed or is missing", () => {
  assert.deepEqual(warningsFor(work, "price_list", retail, false), []);
  assert.deepEqual(warningsFor({ ...work, status: "sold" }, "tear_sheet", retail, true), ["Monsoon: sold"]);
  assert.deepEqual(warningsFor({ ...work, status: "sold" }, "certificate", { ...retail, prices: "none" }, true), []);
  assert.equal(warningsFor({ ...work, price_visibility: "on_request" }, "price_list", retail, false).length, 1);
  assert.deepEqual(problemsFor({ ...work, medium: null, edition_size: 25 }, "certificate"), ["Monsoon: a certificate needs the medium", "Monsoon: a certificate needs which copy it is"]);
  assert.deepEqual(problemsFor({ ...work, medium: null }, "price_list"), []);
});

test("a document without prices or stories does not carry them, and never the record's own price", () => {
  const head = { kind: "price_list" as const, title: "T", as_of: "2027-01-01", gallery: { name: "G", address: null, email: null, phone: null }, by: "B", recipient: null, mark: false, show: null };
  const plain = writeQuick(head, [work], { ...retail, prices: "none" }, false);
  assert.ok(!plain.includes("1234500") && !plain.includes("Rain") && !plain.includes("price\":"));
  assert.ok(!writeQuick(head, [{ ...work, price_visibility: "hidden" }], retail, true).includes("1234500"));
  const trade = writeQuick({ ...head, recipient: "Meera" }, [work], { ...retail, prices: "trade", trade_bps: 1000 }, false);
  assert.ok(!trade.includes("1234500") && !trade.includes("1000,"), "the reader does not learn the full price or the reduction");
});

test("each document has its own link", () => {
  const key = Buffer.alloc(32, 1);
  assert.notEqual(sharingSeal(key, "a"), sharingSeal(key, "b"));
  assert.equal(sharingSeal(key, "a").length, 32);
});
