import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArea, parsePin } from "./pin.js";

test("a pin is two numbers or a Google Maps link", () => {
  const at = { lat: 18.520431, lng: 73.856744 };
  for (const typed of [
    " 18.5204309, 73.8567437 ",
    "18.520431,73.856744",
    // The place, not the middle of the picture.
    "https://www.google.com/maps/place/Hall/@18.5,73.8,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d18.520431!4d73.856744!16s",
    "https://www.google.com/maps?q=18.520431,73.856744",
    "https://www.google.com/maps/search/?api=1&query=18.520431%2C73.856744",
    "https://www.google.com/maps/@18.520431,73.856744,17z",
  ]) assert.deepEqual(parsePin(typed), at, typed);
  assert.deepEqual(parsePin("-33.8688, 151.2093"), { lat: -33.8688, lng: 151.2093 });
  assert.equal(parsePin("  "), null);
  assert.equal(parsePin(undefined), null);
  for (const bad of ["91, 10", "10, 181", "Pune", "18.52", "https://maps.app.goo.gl/abc", "1234, 5"]) assert.throws(() => parsePin(bad), bad);
});

test("an area is four numbers, south before north", () => {
  assert.deepEqual(parseArea("18,73,19,74.5"), [18, 73, 19, 74.5]);
  assert.equal(parseArea(undefined), null);
  for (const bad of ["1,2,3", "19,73,18,74", "a,b,c,d", "1,,2,3"]) assert.throws(() => parseArea(bad), bad);
});
