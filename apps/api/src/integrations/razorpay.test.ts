import "../common/test-env.js";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { methodOf, settlement, signed } from "./razorpay.js";

test("only the body as sent, signed with this secret, passes", () => {
  const body = Buffer.from('{"event":"payment_link.paid"}');
  const good = createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.ok(signed(body, "s3cret", good));
  assert.ok(!signed(Buffer.from('{"event": "payment_link.paid"}'), "s3cret", good));
  assert.ok(!signed(body, "other", good));
  for (const bad of ["", "zz", good.slice(2), `${good}00`]) assert.ok(!signed(body, "s3cret", bad), bad);
});

test("a settled payment or refund balances, fee and GST apart", () => {
  const paid = settlement({ type: "payment", amount_minor: 100_000, credit_minor: 97_640, debit_minor: 0, tax_minor: 360 })!;
  assert.deepEqual(paid, { bank: 97_640, gateway: -100_000, gateway_fees: 2_000, gateway_gst: 360 });
  const back = settlement({ type: "refund", amount_minor: 50_000, credit_minor: 0, debit_minor: 50_000, tax_minor: 0 })!;
  assert.deepEqual(back, { bank: -50_000, gateway: 50_000, gateway_fees: 0, gateway_gst: 0 });
  assert.equal(settlement({ type: "payment", amount_minor: 100, credit_minor: 200, debit_minor: 0, tax_minor: 0 }), null);
});

test("their methods become ours", () => {
  assert.deepEqual(["upi", "emi", "card", "wallet", "netbanking", "new_thing"].map(methodOf), ["upi", "card", "card", "wallet", "netbanking", "card"]);
});
