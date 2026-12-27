import test from "node:test";
import assert from "node:assert/strict";
import { kindOf, markdown, encodePayload, decodePayload, payloadFor, ext, inlineMd } from "../public/artifact-render.mjs";

test("kindOf recognises the artifact types the canvas can render", () => {
  assert.equal(kindOf({ name: "index.html" }), "html");
  assert.equal(kindOf({ name: "report.md" }), "markdown");
  assert.equal(kindOf({ name: "logo.svg" }), "svg");
  assert.equal(kindOf({ name: "app.mjs" }), "code");
  assert.equal(kindOf({ name: "shot.png" }), "image");
  assert.equal(kindOf({ name: "notes", mime: "image/jpeg" }), "image");
  assert.equal(kindOf({ name: "readme" }), "text");
  assert.equal(kindOf({}), "text");
  assert.equal(ext("a/b/c.TSX"), "tsx");
});

test("markdown renders structure and escapes raw HTML", () => {
  const out = markdown(
    [
      "# Title",
      "",
      "A **bold** and *italic* line with `code` and a [link](https://example.com).",
      "",
      "- one",
      "- two",
      "",
      "| a | b |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "```",
      "const x = 1 < 2;",
      "```",
      "",
      "<script>alert(1)</script>",
    ].join("\n"),
  );
  assert.match(out, /<h1>Title<\/h1>/);
  assert.match(out, /<b>bold<\/b>/);
  assert.match(out, /<i>italic<\/i>/);
  assert.match(out, /<code>code<\/code>/);
  assert.match(out, /<a href="https:\/\/example.com" target="_blank" rel="noopener noreferrer">link<\/a>/);
  assert.match(out, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(out, /<table><thead><tr><th>a<\/th><th>b<\/th><\/tr><\/thead>/);
  assert.match(out, /<pre><code>const x = 1 &lt; 2;<\/code><\/pre>/);
  // raw HTML in an artifact is escaped, never executed
  assert.match(out, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(out, /<script>/);
});

test("markdown handles quotes, rules and plain paragraphs", () => {
  const out = markdown("> quoted\n\n---\n\nplain words");
  assert.match(out, /<blockquote>quoted<\/blockquote>/);
  assert.match(out, /<hr>/);
  assert.match(out, /<p>plain words<\/p>/);
});

test("inlineMd escapes quotes and angle brackets", () => {
  assert.equal(inlineMd('<b class="x">'), "&lt;b class=&quot;x&quot;&gt;");
});

test("share payload round-trips through the URL fragment", async () => {
  const source = "<!doctype html><h1>hello</h1>".repeat(40);
  const hash = await encodePayload(payloadFor("index.html", source));
  assert.match(hash, /^a=[zr][A-Za-z0-9_-]+$/);
  // compressed payloads should be smaller than the raw JSON
  assert.ok(hash.length < encodeURIComponent(source).length);
  const back = await decodePayload("#" + hash);
  assert.equal(back.name, "index.html");
  assert.equal(back.kind, "html");
  assert.equal(back.source, source);
  assert.match(back.made, /^\d{4}-\d{2}-\d{2}$/);
});

test("decodePayload rejects junk instead of throwing", async () => {
  for (const bad of ["", "#", "#nonsense", "#a=z!!!", "#a=rAAAA", "#zzz"]) {
    assert.equal(await decodePayload(bad), null, bad);
  }
  // a base64 payload with no source field is not a valid artifact
  const noSource = await encodePayload({ name: "x", kind: "text" });
  assert.equal(await decodePayload("#" + noSource), null);
});

test("payloadFor trims names and infers kind", () => {
  const p = payloadFor("a".repeat(300) + ".md", "# hi");
  assert.equal(p.name.length, 160);
  assert.equal(p.kind, "markdown");
  assert.equal(p.v, 1);
});
