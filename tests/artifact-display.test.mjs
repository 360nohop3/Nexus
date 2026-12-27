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

test("waiting is honest: no water tank, no invented percentage", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  // the fake tank is gone: no canvas, no bubbles, no "buffer full" theatre
  assert.doesNotMatch(html, /class="buffer rise"><canvas/);
  assert.doesNotMatch(html, /Buffer full\. Flowing again\./);
  assert.doesNotMatch(html, /const bubbles=Array\.from/);
  // a hairline that travels, and the real number of seconds
  assert.match(html, /class="wait rise" role="status"/);
  assert.match(html, /sm\.textContent=s\.toFixed\(1\)\+' s'/);
  assert.match(html, /@keyframes waitSweep/);
  // it stops the moment the first word lands, instead of filling on regardless
  assert.match(html, /buffering\(box,ep,3600,\(\)=>firstEvent\)/);
  assert.match(html, /if\(typeof cancelled==='function'&&cancelled\(\)\) return;/);
});

test("online steps signal traffic instead of pretending to fill with water", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  assert.doesNotMatch(html, /wavecap/);
  assert.doesNotMatch(html, /@keyframes caproll/);
  assert.match(html, /const stepHead=label=>ONLINE_STEP\.test/);
  assert.match(html, /class="sigcap" aria-hidden="true"><i><\/i><i><\/i><i><\/i>/);
  assert.match(html, /@keyframes sigBeat/);
  assert.match(html, /\.step\.on \.sigcap i\{opacity:1;animation:sigBeat/);
});

test("the send button is the run light: arrow at rest, molten stop while busy", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  // markup: lava bed, arrow, stop square, and a busy flag that starts at 0
  assert.match(html, /id="bSend" aria-label="Send" data-busy="0"/);
  assert.match(html, /<span class="lava" aria-hidden="true"><i><\/i><i><\/i><i><\/i><\/span>/);
  assert.match(html, /<span class="stopmark" aria-hidden="true"><i><\/i><\/span>/);
  // the lava keeps moving for as long as the work does
  assert.match(html, /@keyframes lavaChurn/);
  assert.match(html, /@keyframes lavaBurst/);
  assert.match(html, /animation:lavaChurn 3\.4s linear infinite/);
  assert.match(html, /\.send\[data-busy="1"\]>\.i\{opacity:0/);
  assert.match(html, /\.send\[data-busy="1"\]>\.stopmark\{opacity:1/);
  // wired both ways: tracked work from the render loop, and a reply from converse
  assert.match(html, /if\(window\.pgSendBusy\) window\.pgSendBusy\(on\)/);
  assert.match(html, /pgSendRunState\(true\);/);
  assert.match(html, /pgSendRunState\(false\);/);
  assert.match(html, /bSendBtn\.setAttribute\('aria-label',on\?'Stop':'Send'\)/);
  // a tap on the square stops the run instead of sending an empty message
  assert.match(html, /if\(window\.pgSendIntercept&&window\.pgSendIntercept\(\)\) return;/);
  assert.match(html, /if\(pgBusy\)\{ pgStop\(\); return true; \}/);
});
