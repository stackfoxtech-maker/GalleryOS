import assert from "node:assert/strict";
import { test } from "node:test";
import { openStatus, type Opening } from "./hours.js";

const place: Opening = {
  timezone: "Asia/Kolkata",
  hours: { tue: ["11:00", "19:00"], wed: ["11:00", "19:00"], sat: ["10:00", "17:00"] },
  closed: [{ from: "2027-03-03", to: "2027-03-06", reason: "Holi" }],
};
const at = (iso: string, p = place) => openStatus(p, new Date(iso));

test("open and closed follow the clock at the gallery, not the server's", () => {
  // Tuesday 2 March 2027, 11:00 in India is 05:30 UTC.
  assert.deepEqual(at("2027-03-02T05:29:00Z"), { open: false, text: "Closed now, opens today at 11:00" });
  assert.deepEqual(at("2027-03-02T05:30:00Z"), { open: true, text: "Open now, closes at 19:00" });
  assert.equal(at("2027-03-02T05:30:00Z", { ...place, timezone: "Europe/London" })?.open, false);
});

test("a holiday closes the day and the next opening skips it", () => {
  // Wednesday 3 March to Saturday 6 March are holidays; the next open day is Tuesday 9 March.
  assert.deepEqual(at("2027-03-02T14:00:00Z"), { open: false, text: "Closed now, opens on 9 March at 11:00" });
  assert.deepEqual(at("2027-03-03T06:00:00Z"), { open: false, text: "Closed today for Holi, opens on Tuesday at 11:00" });
});

test("the last days of a week and no hours at all", () => {
  assert.deepEqual(at("2027-03-12T06:00:00Z"), { open: false, text: "Closed now, opens tomorrow at 10:00" });
  assert.equal(at("2027-03-12T06:00:00Z", { ...place, hours: {} }), null);
  assert.deepEqual(at("2027-03-12T06:00:00Z", { ...place, closed: [{ from: "2027-01-01", to: "2027-12-31", reason: null }] }), { open: false, text: "Closed today" });
});
