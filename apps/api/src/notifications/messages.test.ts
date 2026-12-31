import assert from "node:assert/strict";
import { test } from "node:test";
import { enquiryEmail, holdEmail, invitationEmail, securityAlert } from "./messages.js";

test("an invitation names the gallery, role, address and last day in India", () => {
  const mail = invitationEmail(
    { email: "ravi@x.test", gallery: "Gallery\r\nBcc: all@x.test", role: "Sales", expires_at: new Date("2027-01-06T20:00:00Z") },
    "https://web.test",
  );
  assert.deepEqual(mail.to, ["ravi@x.test"]);
  assert.equal(mail.subject, "Gallery Bcc: all@x.test invited you to Gallery OS"); // one line: no injected header
  assert.match(mail.text, /as Sales\./);
  assert.match(mail.text, /https:\/\/web\.test\/app\/new/);
  assert.match(mail.text, /7 January 2027/);
});

test("an enquiry email is answered to the visitor", () => {
  const visitor = { id: "e1", message: "Is it framed?\n\nThanks", name: "Meera", email: "meera@x.test", phone: null, artwork: "Monsoon" };
  const mail = enquiryEmail(visitor, ["a@g.test", "b@g.test"], "https://web.test");
  assert.equal(mail.subject, "New enquiry from Meera about Monsoon");
  assert.deepEqual(mail.replyTo, { name: "Meera", address: "meera@x.test" });
  assert.match(mail.text, /Is it framed\?\n\nThanks/);
  assert.ok(mail.text.includes("https://web.test/app/inbox/e1") && !mail.text.includes("Phone"));
  assert.equal(enquiryEmail({ ...visitor, email: null }, ["a@g.test"], "https://web.test").replyTo, undefined);
});

test("hold emails say when, for whom and who is next", () => {
  const hold = { artwork_id: "a1", artwork: "Monsoon", contact: "Meera", until: new Date("2027-01-05T18:29:59Z"), available: true, next: "Ravi" };
  const soon = holdEmail(hold, false, ["o@g.test"], "https://web.test");
  assert.equal(soon.subject, "Hold ends soon: Monsoon for Meera");
  assert.match(soon.text, /ends on 5 Jan 2027, 11:59/);
  const ended = holdEmail(hold, true, ["o@g.test"], "https://web.test");
  assert.match(ended.text, /available again/);
  assert.match(ended.text, /Next on the waitlist: Ravi\./);
  assert.doesNotMatch(holdEmail({ ...hold, available: false, next: null }, true, ["o@g.test"], "https://web.test").text, /available again|waitlist/);
});

test("a security alert says who and how often, never what or how much", () => {
  const mail = securityAlert({ gallery: "Rao", kind: "prices", at: new Date("2027-01-05T18:29:59Z") }, [{ person: "Ravi\r\nBcc: x@x.test", n: 3 }, { person: "Meera", n: 1 }], ["o@g.test"], "https://web.test");
  assert.equal(mail.subject, "Prices were changed: Rao");
  assert.ok(mail.text.includes("- Ravi Bcc: x@x.test, 3 times\n- Meera\n") && mail.text.includes("https://web.test/app/settings/security?topic=prices"));
});
