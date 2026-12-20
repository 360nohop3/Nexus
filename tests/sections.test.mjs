import test from "node:test";
import assert from "node:assert/strict";
import { inspectZip, makeZip, openZipEntry, redactHtmlImages, selectLines, hasZipSignature } from "../src/lib/sections.mjs";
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
  const zip = makeZip([{ name: "docs/readme.txt", content: "hello" }, { name: "inner.zip", content: "nested" }]);
  const listing = inspectZip(zip);
  assert.equal(listing.count, 2);
  assert.equal(listing.items[0].type, "file");
  assert.equal(openZipEntry(zip, "docs/readme.txt").toString(), "hello");
  assert.throws(() => makeZip([{ name: "../evil.txt", content: "bad" }]), /unsafe path/);
  assert.throws(() => openZipEntry(zip, "inner.zip"), /Nested ZIP/);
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
