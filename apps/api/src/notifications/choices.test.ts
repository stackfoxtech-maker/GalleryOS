import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { muteToken, readMuteToken } from "./choices.js";

test("the link in an email turns off that kind for that person only", () => {
  const key = randomBytes(32);
  const user = "01a2cb22-b872-7273-b1c0-52c0bc08d891";
  const token = muteToken(key, user, "reminders");
  assert.deepEqual(readMuteToken(key, token), { user, kind: "reminders" });
  assert.equal(readMuteToken(key, token.replace("reminders", "messages")), null);
  assert.equal(readMuteToken(key, token.replace("01a2", "01a3")), null);
  assert.equal(readMuteToken(randomBytes(32), token), null);
  for (const bad of ["", "..", `${user}.reminders.`, `${user}.security.x`]) assert.equal(readMuteToken(key, bad), null);
});
