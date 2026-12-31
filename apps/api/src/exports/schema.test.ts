import assert from "node:assert/strict";
import { test } from "node:test";
import { choices, describe, pathOf } from "./schema.js";

test("the values a column allows are read from its rule", () => {
  assert.equal(choices("CHECK ((kind = ANY (ARRAY['image'::text, 'video'::text])))"), "image, video");
  assert.equal(choices("CHECK ((length(name) > 2))"), null);
  assert.equal(choices(null), null);
});

test("columns are described as they are named in the files", () => {
  const c = { table: "invoices", links_to: null, rule: null };
  assert.deepEqual(describe({ ...c, name: "total_minor", type: "bigint" }).slice(1, 3), ["total", "amount, in rupees or the currency beside it"]);
  assert.deepEqual(describe({ ...c, name: "contact_id", type: "uuid", links_to: "contacts.id" }), ["invoices", "contact_id", "id", "contacts.id", null, null]);
  assert.equal(describe({ ...c, name: "buyer_tax_id_enc", type: "bytea" })[1], "buyer_tax_id");
  assert.equal(describe({ ...c, name: "data_enc", type: "bytea" })[1], "file");
});

test("a file name cannot leave its folder", () => {
  assert.equal(pathOf("record_files", "1", "../../etc/x.pdf"), "files/record_files/1-.._.._etc_x.pdf");
  assert.equal(pathOf("record_files", "1", "C:\\a?.pdf. "), "files/record_files/1-C__a_.pdf_");
  assert.equal(pathOf("record_files", "1", "चालान.pdf"), "files/record_files/1-चालान.pdf");
});
