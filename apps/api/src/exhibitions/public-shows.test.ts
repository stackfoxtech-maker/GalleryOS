import "../common/test-env.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { group } from "./public-shows.service.js";

test("each show falls in one group of the calendar", () => {
  assert.equal(group({ state: "open", opens_today: true, days_left: 40 }), "today");
  assert.equal(group({ state: "upcoming", opens_today: true, days_left: 40 }), "today"); // an opening the evening before the first day
  assert.equal(group({ state: "open", opens_today: null, days_left: 0 }), "closing");
  assert.equal(group({ state: "open", opens_today: false, days_left: 14 }), "closing");
  assert.equal(group({ state: "open", opens_today: false, days_left: 15 }), "open");
  assert.equal(group({ state: "upcoming", opens_today: null, days_left: 5 }), "upcoming");
});
