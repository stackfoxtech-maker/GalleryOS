import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32, inflateRawSync } from "node:zlib";
import { zip } from "./zip.js";

test("each file is where the directory says, whole", () => {
  const files = { "a.csv": "x,y\r\n1,2\r\n", "data/कला.json": JSON.stringify({ n: "कला".repeat(500) }), "empty.txt": "" };
  const out = zip(files);
  const end = out.length - 22;
  assert.equal(out.readUInt32LE(end), 0x06054b50);
  assert.equal(out.readUInt16LE(end + 10), 3);
  let at = out.readUInt32LE(end + 16);
  for (const [name, content] of Object.entries(files)) {
    assert.equal(out.readUInt32LE(at), 0x02014b50);
    const [crc, packed, size, length] = [out.readUInt32LE(at + 16), out.readUInt32LE(at + 20), out.readUInt32LE(at + 24), out.readUInt16LE(at + 28)];
    assert.equal(out.toString("utf8", at + 46, at + 46 + length), name);
    const local = out.readUInt32LE(at + 42);
    assert.equal(out.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + out.readUInt16LE(local + 26);
    const data = inflateRawSync(out.subarray(start, start + packed));
    assert.equal(data.toString(), content);
    assert.equal(data.length, size);
    assert.equal(crc32(data), crc);
    at += 46 + length;
  }
  assert.equal(at, end);
});
