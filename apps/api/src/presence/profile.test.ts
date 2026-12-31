import "../common/test-env.js"; // first: the service reads the config
import assert from "node:assert/strict";
import { test } from "node:test";
import { splitSensitive, withPending } from "./profile.service.js";

const place = (id: string, address: string | null, name = "Main") => ({ id, name, address, city: "Pune", timezone: "Asia/Kolkata", hours: {}, closed: [], access: [], pin: null });
const live = { name: "Gallery A", city: "Pune", places: [place("1", "1 Old Road")] };

test("on a public profile a new name or address waits, and the rest is live at once", () => {
  const next = { name: "Gallery B", city: "Pune", places: [place("1", "2 New Road", "Ground floor"), place("2", "3 Far Road")] };
  const split = splitSensitive(live, next);
  assert.equal(split.name, "Gallery A");
  assert.deepEqual(split.places, [place("1", "1 Old Road", "Ground floor"), { ...place("2", null), city: null }]);
  assert.deepEqual(split.pending, { name: "Gallery B", places: { "1": { address: "2 New Road", city: "Pune", pin: null }, "2": { address: "3 Far Road", city: "Pune", pin: null } } });
  // What the editor shows is exactly what was typed.
  const { pending: _, ...shown } = withPending(split);
  assert.deepEqual(shown, next);
});

test("an edit that touches neither, or puts them back, leaves nothing waiting", () => {
  assert.equal(splitSensitive(live, { ...live, places: [place("1", "1 Old Road", "Upstairs")] }).pending, null);
  assert.equal(splitSensitive(live, { ...live, places: [] }).pending, null);
});

test("a pin moves at once, but a new address keeps the old pin until both are accepted", () => {
  const pin = { lat: 18.5, lng: 73.8 };
  const pinned = { ...live, places: [{ ...place("1", "1 Old Road"), pin }] };
  assert.deepEqual(splitSensitive(live, pinned), { ...pinned, pending: null });
  const moved = { ...live, places: [{ ...place("1", "2 New Road"), pin: { lat: 19, lng: 72 } }] };
  const split = splitSensitive(pinned, moved);
  assert.deepEqual(split.places, pinned.places);
  assert.deepEqual(withPending(split).places, moved.places);
});
