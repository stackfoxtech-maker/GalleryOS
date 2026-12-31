import assert from "node:assert/strict";
import { test } from "node:test";
import { tableCsv, trend } from "./shape.js";

const on = (...days: string[]) => days.map((day) => ({ day, value: 100 }));

test("a trend has every month of the period, empty ones too, across a year end", () => {
  const t = trend("Sales", "money", "2026-11-15", "2027-03-02", on("2026-11-20", "2026-11-21", "2026-12-31", "2027-03-01", "2027-03-02"))!;
  assert.deepEqual(t.points, [
    { month: "2026-11", value: 200 }, { month: "2026-12", value: 100 }, { month: "2027-01", value: 0 }, { month: "2027-02", value: 0 }, { month: "2027-03", value: 200 },
  ]);
});

test("too little data gives no trend", () => {
  assert.equal(trend("Sales", "money", "2026-01-01", "2026-12-31", on("2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01")), null); // four records
  assert.equal(trend("Sales", "money", "2026-01-01", "2026-12-31", on("2026-01-01", "2026-01-02", "2026-02-01", "2026-02-02", "2026-02-03")), null); // two months
});

test("a CSV has amounts in rupees, and text cannot run as a formula", () => {
  const csv = tableCsv({ title: "x", columns: [{ label: "Buyer", kind: "text" }, { label: "Owed", kind: "money" }, { label: "Copies", kind: "count" }], rows: [{ cells: ["=1+1", -12345, 2] }, { cells: ["Meera", null, 0] }] });
  assert.equal(csv, "\uFEFFBuyer,Owed (INR),Copies\r\n'=1+1,-123.45,2\r\nMeera,,0\r\n");
});
