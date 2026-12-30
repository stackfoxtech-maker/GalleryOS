import assert from "node:assert/strict";
import { test } from "node:test";
import { deliverySignature, imageUrl, signParams, uploadForm, verifyUpload } from "./cloudinary.js";

const account = { cloudName: "demo", apiKey: "123", apiSecret: "abcd" };

test("signs parameters as Cloudinary's documented example", () => {
  // https://cloudinary.com/documentation/authentication_signatures
  const params = { eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 };
  assert.equal(signParams(params, "abcd"), "bfd09f95f331f558cbd1320e67aa8d488770583e");
});

test("upload form is private and signed", () => {
  const { url, fields } = uploadForm(account, "t/a/m", 1315060510_000);
  assert.equal(url, "https://api.cloudinary.com/v1_1/demo/image/upload");
  assert.equal(fields.type, "authenticated");
  assert.equal(fields.signature, signParams({ public_id: "t/a/m", timestamp: 1315060510, type: "authenticated" }, "abcd"));
});

test("upload answers are checked", () => {
  const good = signParams({ public_id: "t/a/m", version: "17" }, "abcd");
  assert.ok(verifyUpload(account, "t/a/m", "17", good));
  assert.ok(!verifyUpload(account, "t/a/other", "17", good));
  assert.ok(!verifyUpload(account, "t/a/m", "17", "short"));
});

test("delivery URLs carry an 8-character signature over transformation and id", () => {
  assert.match(imageUrl(account, "t/a/m", "thumb"), /^https:\/\/res\.cloudinary\.com\/demo\/image\/authenticated\/s--[\w-]{8}--\/c_limit,w_480\/f_auto,q_auto\/t\/a\/m$/);
});

test("delivery signature matches Cloudinary's documented example", () => {
  // https://cloudinary.com/documentation/delivery_url_signatures
  assert.equal(deliverySignature("c_fill,w_300,h_250/e_grayscale", "sample-authenticated.png", "abcd"), "iDy_JeBq");
});
