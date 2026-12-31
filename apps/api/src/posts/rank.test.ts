import assert from "node:assert/strict";
import { test } from "node:test";
import { rank, reason, score, type Candidate } from "./rank.js";

const at = new Date("2027-01-05T12:00:00Z");
let n = 0;
const post = (over: Partial<Candidate> = {}): Candidate => ({
  id: `p${String(++n).padStart(4, "0")}`,
  author: `g${n}`,
  followers: 1000,
  published: at,
  likes: 0,
  comments: 0,
  saves: 0,
  impressions: 0,
  trust: 0,
  follows_gallery: false,
  follows_artist: null,
  follows_show: false,
  liked: 0,
  local: false,
  seen: false,
  ...over,
});

test("follows beat strangers, fresh beats old, and a seen post drops", () => {
  assert.ok(score(post({ follows_gallery: true }), at) > score(post(), at));
  assert.ok(score(post(), at) > score(post({ published: new Date("2027-01-03T12:00:00Z") }), at));
  assert.ok(score(post({ follows_gallery: true, seen: true }), at) < score(post(), at));
  assert.ok(score(post({ saves: 20, impressions: 500 }), at) > score(post({ likes: 50, impressions: 500 }), at));
  // Smoothing: one like on one view does not beat a post that many people like.
  assert.ok(score(post({ likes: 1, impressions: 1 }), at) < score(post({ likes: 300, impressions: 1000 }), at));
});

test("every ten have at most two from one author", () => {
  const busy = Array.from({ length: 8 }, () => post({ author: "busy", follows_gallery: true }));
  const first = rank([...busy, ...Array.from({ length: 20 }, () => post())], at).slice(0, 10);
  assert.equal(first.filter((c) => c.author === "busy").length, 2);
});

test("every ten have a local post and one from a small gallery while there are any", () => {
  const strong = Array.from({ length: 30 }, () => post({ follows_gallery: true, trust: 2 }));
  const old = new Date("2026-12-01T00:00:00Z");
  const ranked = rank([...strong, post({ local: true, published: old }), post({ followers: 3, published: old })], at);
  assert.ok(ranked.slice(0, 10).some((c) => c.local));
  assert.ok(ranked.slice(0, 10).some((c) => c.followers === 3));
  assert.equal(ranked.length, 32);
  assert.equal(new Set(ranked.map((c) => c.id)).size, 32);
});

test("with one gallery only, nothing is lost", () => {
  assert.equal(rank(Array.from({ length: 5 }, () => post({ author: "one" })), at).length, 5);
});

test("the reason is the strongest one", () => {
  assert.equal(reason(post({ follows_gallery: true, local: true })), "follow_gallery");
  assert.equal(reason(post({ follows_artist: "A", local: true })), "follow_artist");
  assert.equal(reason(post({ local: true })), "local");
  assert.equal(reason(post()), "new");
});
