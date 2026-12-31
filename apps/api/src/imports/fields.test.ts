import assert from "node:assert/strict";
import { test } from "node:test";
import "../common/test-env.js";
import { STYLES, SUBJECTS } from "../inventory/artworks.service.js";
import { contactRow, guess, workRow } from "./fields.js";

const options = { unit: "cm", status: "available" } as const;
const columns = ["Stock Number", "Artist", "Title", "Date", "Dimensions", "Retail Price", "Status", "Edition"];
const read = (row: string[]) => workRow(row, guess("works", columns), options);
const input = (row: string[]) => {
  const r = read(row);
  assert.ok("input" in r, JSON.stringify(r));
  return r.input;
};

test("guesses columns by their names, each once", () => {
  assert.deepEqual(guess("works", columns), { title: 2, artist: 1, inventory_no: 0, year_made: 3, dimensions: 4, edition_size: 7, status: 6, price: 5 });
});
test("reads sizes, prices, dates and words as galleries write them", () => {
  const w = input(["A-1", "Asha Rao", "Rain", "c. 1998", "90 x 60.5 cm", "₹2,50,000.50", "For sale", "Edition of 25"]);
  assert.deepEqual([w.height_mm, w.width_mm, w.year_made, w.retail_price_minor, w.status, w.edition_size], [900, 605, 1998, 25000050, "available", 25]);
  assert.equal(input(["", "A", "T", "", '10 × 12"', "POA", "", ""]).height_mm, 254);
  assert.equal(input(["", "A", "T", "", "", "", "", "Unique"]).edition_size, 1);
});
test("refuses what it does not understand, and says which value", () => {
  for (const [row, about] of [
    [["", "A", "T", "", "", "2.5 lakh", "", ""], "2.5 lakh"],
    [["", "A", "T", "", "big", "", "", ""], "big"],
    [["", "A", "T", "", "", "", "lost", ""], "lost"],
    [["", "", "T", "", "", "", "", ""], "artist"],
    [["bad id!", "A", "T", "", "", "", "", ""], "inventory_no"],
  ] as [string[], string][]) {
    const r = read(row);
    assert.ok("error" in r && r.error.includes(about), JSON.stringify(r));
  }
});
test("contacts: joined names, kinds and a bad email", () => {
  const mapping = guess("contacts", ["First Name", "Last Name", "Email", "Type", "Tags"]);
  const r = contactRow(["Meera", "Iyer", "Meera@X.test", "Client; Architect", "vip, delhi"], mapping);
  assert.ok("input" in r);
  assert.deepEqual([r.input.full_name, r.input.email, r.input.types, r.input.tags], ["Meera Iyer", "meera@x.test", ["collector", "designer"], ["vip", "delhi"]]);
  assert.ok("error" in contactRow(["M", "", "nope", "", ""], mapping));
});

test("reads styles and subjects in other words, and refuses ones it does not have", () => {
  const row = (style: string, subject: string) => workRow(["A", "T", style, subject], { artist: 0, title: 1, style: 2, subject: 3 }, options);
  const said = (style: string, subject: string) => {
    const r = row(style, subject);
    assert.ok("input" in r, JSON.stringify(r));
    return [r.input.style, r.input.subject];
  };
  assert.deepEqual(said("Realism", "Portraits"), ["realist", "portrait"]);
  assert.deepEqual(said("surrealist", "Still Life"), ["surrealist", "still_life"]);
  assert.deepEqual(said("Pop art", "Landscapes"), ["pop", "landscape"]);
  assert.deepEqual(said("Folk and tribal", "myth"), ["folk_tribal", "myth_faith"]);
  assert.deepEqual(said("Abstraction", ""), ["abstract", null]);
  for (const key of STYLES) assert.deepEqual(said(key.replaceAll("_", " "), ""), [key, null]); // as our own export writes them
  for (const key of SUBJECTS) assert.deepEqual(said("", key.replaceAll("_", " ")), [null, key]);
  assert.match((row("Cubism", "") as { error: string }).error, /Style "Cubism" is not one we know\. Use one of abstract/);
});
