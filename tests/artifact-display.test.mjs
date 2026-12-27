import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { displaySource } from "../public/artifact-render.mjs";

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

test("text artifacts are decoded from the base64 wire format", () => {
  const page = "<!doctype html>\n<html><body><h1>Hi</h1></body></html>";
  assert.equal(displaySource("index.html", b64(page), { mime: "" }), page);
  // a single long line with no spaces is what the canvas used to render raw
  const minified = "<!doctype html><html><head><style>body{margin:0}</style></head><body><div id=a></div><script>console.log(1)</script></body></html>";
  assert.equal(displaySource("index.html", b64(minified)), minified);
  // wrapped base64 still decodes
  const wrapped = b64(page).replace(/(.{20})/g, "$1\n");
  assert.equal(displaySource("notes.md", wrapped), page);
});

test("real text is left alone", () => {
  const page = "<!doctype html><html><body>already text</body></html>";
  assert.equal(displaySource("index.html", page), page);
  const md = "# Title\n\nsome markdown with **bold** text.";
  assert.equal(displaySource("notes.md", md), md);
  // short strings are never treated as base64
  assert.equal(displaySource("a.txt", "aGVsbG8="), "aGVsbG8=");
  // a long all-letter word is not base64 either (no padding, wrong length)
  assert.equal(displaySource("a.txt", "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz"), "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz");
});

test("binary artifacts keep their base64 payload", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
  assert.equal(displaySource("shot.png", png, { mime: "image/png" }), png);
  assert.equal(displaySource("data.zip", b64("x").repeat(40)), b64("x").repeat(40));
});

test("undecodable payloads fall back to the original", () => {
  const notBase64 = "<!doctype html>" + "x".repeat(80);
  assert.equal(displaySource("index.html", notBase64), notBase64);
  const junk = "!!!! not base64 at all !!!!" + "y".repeat(80);
  assert.equal(displaySource("index.html", junk), junk);
  // decodes to control bytes -> keep as-is
  const binary = Buffer.from(Array.from({ length: 80 }, (_, i) => i % 32)).toString("base64");
  assert.equal(displaySource("index.html", binary), binary);
});

test("the canvas decodes before it stores, previews and shares", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  assert.match(html, /source=displaySource\(name,source,extra\)/);
  assert.match(html, /function repairStored\(\)/);
  // downloads keep the real mime and decode images
  assert.match(html, /blob=new Blob\(\[bytes\]/);
});

test("the thread no longer scrolls itself", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  assert.doesNotMatch(html, /\blet stick\b/);
  assert.doesNotMatch(html, /scroller\.scrollTop\+=/);
  assert.doesNotMatch(html, /scrollBottom\?\.\(\)/);
  assert.doesNotMatch(html, /scrollIntoView/);
});

test("buffering and online steps use the wavy-water animation", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  // buffering: a wide water tank with layered waves, foam and bubbles
  assert.match(html, /class="buffer rise"><canvas width="208" height="128">/);
  assert.match(html, /Buffer full\. Flowing again\./);
  assert.match(html, /const bubbles=Array\.from/);
  // online/search steps render a capsule that fills with water
  assert.match(html, /const stepHead=label=>ONLINE_STEP\.test/);
  assert.match(html, /\.step\.on \.wavecap i\{top:34%/);
  assert.match(html, /@keyframes caproll/);
});
