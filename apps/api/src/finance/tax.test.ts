import assert from "node:assert/strict";
import { test } from "node:test";
import { documentNumber, financialYear, gstValue, lineTax, taxMode } from "./tax.js";

const MH = "27AAPFU0939F1ZV";
const sale = { gstin: MH, placeOfSupply: "27", export: false, lut: false };

test("the split follows the place of supply", () => {
  assert.equal(taxMode(sale), "intra");
  assert.equal(taxMode({ ...sale, placeOfSupply: "29" }), "inter");
  assert.equal(taxMode({ ...sale, placeOfSupply: "96", export: true }), "inter");
  assert.equal(taxMode({ ...sale, placeOfSupply: "96", export: true, lut: true }), "none");
  assert.equal(taxMode({ ...sale, gstin: null }), "none");
});

test("tax to the paisa, halves up, equal halves within a state", () => {
  assert.deepEqual(lineTax(25_000_000, 500, "intra"), { cgst: 625_000, sgst: 625_000, igst: 0 }); // ₹2,50,000 at 5%
  assert.deepEqual(lineTax(25_000_000, 500, "inter"), { cgst: 0, sgst: 0, igst: 1_250_000 });
  assert.deepEqual(lineTax(101, 500, "intra"), { cgst: 3, sgst: 3, igst: 0 }); // 2.525 -> 3
  assert.deepEqual(lineTax(101, 500, "inter"), { cgst: 0, sgst: 0, igst: 5 }); // 5.05 -> 5
  assert.deepEqual(lineTax(10, 500, "inter"), { cgst: 0, sgst: 0, igst: 1 }); // 0.5 -> 1
  assert.deepEqual(lineTax(100, 25, "intra"), { cgst: 0, sgst: 0, igst: 0 }); // 0.125 each
  assert.deepEqual(lineTax(1e15, 2800, "inter"), { cgst: 0, sgst: 0, igst: 2.8e14 });
  assert.deepEqual(lineTax(25_000_000, 500, "none"), { cgst: 0, sgst: 0, igst: 0 });
});

test("financial years run April to March and numbers fit GST's 16 characters", () => {
  assert.equal(financialYear("2027-03-31"), "2026-27");
  assert.equal(financialYear("2027-04-01"), "2027-28");
  assert.equal(financialYear("2099-12-31"), "2099-00");
  assert.equal(documentNumber("tax_invoice", "2026-27", 1), "INV/26-27/0001");
  assert.ok(documentNumber("tax_invoice", "2026-27", 999_999).length <= 16);
});

test("the margin scheme charges GST on what is left after the purchase price, and never on a loss", () => {
  assert.deepEqual([gstValue(100, null), gstValue(100, 60), gstValue(100, 100), gstValue(100, 130), gstValue(100, 0)], [100, 40, 0, 0, 100]);
});
