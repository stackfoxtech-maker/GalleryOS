import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv, toCsv } from "./csv.js";

test("reads quotes, line breaks in cells, blank lines and a byte order mark", () => {
  assert.deepEqual(parseCsv('\uFEFFTitle,Note\r\n"Rain, ""heavy""","two\nlines"\r\n\r\nLast,'), [["Title", "Note"], ['Rain, "heavy"', "two\nlines"], ["Last", ""]]);
});
test("finds semicolons and tabs", () => {
  assert.deepEqual(parseCsv("a;b\n1,5;2"), [["a", "b"], ["1,5", "2"]]);
  assert.deepEqual(parseCsv("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
});
test("writes what it can read, and never a formula", () => {
  const rows = [["a", 'say "hi"', "x,y\nz"], ["=1+1", -5, "+91 98200 00000"], ["@cmd", null, "-x"]];
  const text = toCsv(rows);
  assert.deepEqual(parseCsv(text), [["a", 'say "hi"', "x,y\nz"], ["'=1+1", "-5", "+91 98200 00000"], ["'@cmd", "", "'-x"]]);
});
