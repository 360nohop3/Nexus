import test from "node:test";
import assert from "node:assert/strict";
import { zipSync } from "fflate";
import { inspectZip, makeZip, openZipEntry, redactHtmlImages, selectLines, hasZipSignature, searchZipEntries } from "../src/lib/sections.mjs";
import { artifactTools } from "../src/lib/artifacts.mjs";

test("line sections report loaded range and total", () => {
  const section = selectLines(Array.from({ length: 300 }, (_, i) => `line-${i + 1}`).join("\n"), { startLine: 21, endLine: 28 });
  assert.equal(section.startLine, 21);
  assert.equal(section.endLine, 28);
  assert.match(section.text, /Section 21/);
});

test("HTML embedded images become placeholders with separately returned media", () => {
  const image = Buffer.from("small image").toString("base64");
  const result = redactHtmlImages(`<img src="data:image/png;base64,${image}">`);
  assert.match(result.text, /available separately/);
  assert.equal(result.images.length, 1);
});

test("ZIP sniffing works when a share link omits the filename and MIME type", () => {
  assert.equal(hasZipSignature(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x70, 0x61, 0x79, 0x6c, 0x6f, 0x61, 0x64])), true);
  assert.equal(hasZipSignature(Buffer.from("ordinary text")), false);
});

test("ZIP listing, safe entry open and traversal rejection", () => {
  const nested = makeZip([{ name: "inner/readme.txt", content: "nested hello" }]);
  const zip = makeZip([{ name: "docs/readme.txt", content: "hello" }, { name: "inner.zip", content: nested }]);
  const listing = inspectZip(zip);
  assert.equal(listing.count, 2);
  assert.equal(listing.items[0].type, "file");
  assert.equal(openZipEntry(zip, "docs/readme.txt").toString(), "hello");
  assert.equal(openZipEntry(zip, "inner.zip!/inner/readme.txt").toString(), "nested hello");
  assert.throws(() => openZipEntry(zip, "inner.zip!/../escape.txt"), /not found|unsafe|traverse/i);
  assert.throws(() => openZipEntry(zip, "inner.zip!/nested.zip!/x.txt"), /one level/);
  assert.throws(() => makeZip([{ name: "../evil.txt", content: "bad" }]), /unsafe path/);
});

test("ZIP search finds paths and text content across entries", () => {
  const zip = makeZip([
    { name: "src/main.py", content: "# todo: check this\nprint('ready')" },
    { name: "docs/notes.txt", content: "another TODO item" },
    { name: "assets/image.bin", content: Buffer.from([0, 1, 2]) },
  ]);
  const result = searchZipEntries(zip, "todo");
  assert.equal(result.entryCount, 3);
  assert.equal(result.pathMatches.length, 0);
  assert.equal(result.contentMatches.length, 2);
  assert.deepEqual(result.contentMatches.map((item) => item.name), ["src/main.py", "docs/notes.txt"]);
  assert.throws(() => searchZipEntries(zip, ""), /search term/);
});

test("ZIP limit errors report actual and allowed entry and expansion sizes", () => {
  const overCount = zipSync(Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`f${i}.txt`, new Uint8Array([1])])));
  assert.throws(() => inspectZip(Buffer.from(overCount)), /501 entries; the limit is 500/);

  const oversized = Buffer.from(zipSync({ "big.txt": new Uint8Array([1]) }));
  let central = -1;
  for (let p = oversized.length - 22; p >= 0; p--) {
    if (oversized.readUInt32LE(p) === 0x02014b50) { central = p; break; }
  }
  assert.notEqual(central, -1);
  oversized.writeUInt32LE(200_000_001, central + 24);
  assert.throws(() => inspectZip(oversized), /200000001 bytes; the expanded-size limit is 200000000 bytes/);
});

test("file artifact tools return downloads and reject ambiguous edits", () => {
  const create = artifactTools.find((t) => t.spec.function.name === "create_file");
  let event;
  const result = create.run({ name: "notes.txt", content: "hello" }, (value) => { event = value; });
  assert.equal(result.downloaded, true);
  assert.equal(Buffer.from(event.artifact.data, "base64").toString(), "hello");
  const edit = artifactTools.find((t) => t.spec.function.name === "edit_file");
  assert.throws(() => edit.run({ name: "a.txt", content: "one one", find: "one", replace: "two" }, () => {}), /more than once/);
});
