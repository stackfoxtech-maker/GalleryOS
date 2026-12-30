import assert from "node:assert/strict";
import { test } from "node:test";
import { day, list, text } from "./input.js";

const inDays = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(Date.now() + n * 86_400_000);

test("days: today to the limit, and only real ones", () => {
  assert.equal(day("until", inDays(0), 90), inDays(0));
  assert.equal(day("until", inDays(90), 90), inDays(90));
  for (const bad of [inDays(-1), inDays(91), "31-12-2099", "", undefined]) assert.throws(() => day("until", bad, 90), String(bad));
  assert.throws(() => day("until", "2099-02-31"));
});

test("lists are trimmed, lower case and without repeats", () => {
  assert.deepEqual(list("tags", [" VIP ", "vip", "", "Pune"]), ["vip", "pune"]);
  assert.throws(() => list("tags", "vip"));
});

test("line breaks are stored as \\n", () => assert.equal(text("body", "a\r\n\r\nb ", 10), "a\n\nb"));
