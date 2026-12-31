import assert from "node:assert/strict";
import { test } from "node:test";
import { player, readAddress, verdict } from "./providers.js";
import { BlockedAddress, isPublic, publicLookup, statusOf } from "./safe-fetch.js";

const YT = "dQw4w9WgXcQ";
test("one video is one link, however it was copied", () => {
  for (const a of [`https://www.youtube.com/watch?v=${YT}&si=abc&t=4`, `https://youtu.be/${YT}?si=x`, `http://m.youtube.com/shorts/${YT}`, `youtube.com/embed/${YT}`])
    assert.deepEqual(readAddress(a), { provider: "youtube", ref: YT, url: `https://www.youtube.com/watch?v=${YT}` }, a);
  assert.equal(readAddress("https://vimeo.com/76979871/abcdef0123")?.ref, "76979871/abcdef0123");
  assert.equal(readAddress("https://player.vimeo.com/video/76979871?h=abcdef0123")?.ref, "76979871/abcdef0123");
  assert.equal(readAddress("https://www.instagram.com/some.gallery/reel/C1abcDEF_-1/?igsh=x")?.url, "https://www.instagram.com/p/C1abcDEF_-1/");
  assert.equal(readAddress("https://open.spotify.com/intl-de/episode/4rOoJ6Egrf8K2IrywzwOMk")?.ref, "episode/4rOoJ6Egrf8K2IrywzwOMk");
});

test("players come only from the official hosts; the rest are cards", () => {
  const p = (a: string) => player(readAddress(a)!);
  assert.match(p(`https://youtu.be/${YT}`)!, /^https:\/\/www\.youtube-nocookie\.com\/embed\//);
  assert.match(p("https://soundcloud.com/a/b")!, /^https:\/\/w\.soundcloud\.com\/player\/\?url=https%3A%2F%2Fsoundcloud\.com%2Fa%2Fb&/);
  assert.match(p("https://www.facebook.com/gallery/videos/123/")!, /plugins\/video\.php\?href=https%3A/);
  assert.match(p("https://podcasts.apple.com/in/podcast/a-talk/id123456?i=99")!, /^https:\/\/embed\.podcasts\.apple\.com\/in\/podcast\/a-talk\/id123456\?i=99$/);
  for (const card of ["https://www.tiktok.com/@a/video/1", "https://x.com/a/status/1", "https://example.org/review", "https://fb.watch/abc/", "https://soundcloud.com/a", "https://www.youtube.com/@gallery", "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ"])
    assert.equal(p(card), null, card);
  assert.equal(readAddress("https://youtube.com.evil.example/x")?.provider, "web");
});

test("only plain https addresses are taken, without what follows people", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://a.b/c", "https://user:pw@example.org/", "https://example.org:8443/", "localhost/x", "", "not an address"]) assert.equal(readAddress(bad), null, bad);
  assert.equal(readAddress("http://example.org/a?utm_source=x&id=2&fbclid=y")?.url, "https://example.org/a?id=2");
});

test("a page that turns robots away is not a dead one", () => {
  assert.deepEqual([200, 403, 429, 999, 404, 410, 500].map((s) => verdict("web", s)), ["ok", "ok", "ok", "ok", "gone", "gone", "failed"]);
  assert.deepEqual([200, 400, 401, 403, 404].map((s) => verdict("youtube", s)), ["ok", "gone", "ok", "gone", "gone"]);
});

test("private addresses are never opened", async () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.100.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "x"]) assert.equal(isPublic(a), false, a);
  for (const a of ["1.1.1.1", "93.184.216.34", "2606:4700:4700::1111", "172.32.0.1"]) assert.equal(isPublic(a), true, a);
  for (const a of ["https://127.0.0.1/", "https://[::1]/", "https://[::ffff:10.0.0.1]/", "https://2130706433/", "http://example.org/", "https://localhost/"]) await assert.rejects(statusOf(a), BlockedAddress, a);
  const error = await new Promise((done) => publicLookup("localhost", { all: true }, (e) => done(e)));
  assert.ok(error instanceof BlockedAddress);
});
