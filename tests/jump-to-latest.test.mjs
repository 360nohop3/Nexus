import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("public/liquid-glass.html", "utf8");

test("the jump-to-latest bubble exists and is real glass", () => {
  assert.match(html, /class="jumpdown" id="bJump" data-g="chrome"/);
  assert.match(html, /\.jumpdown\{position:fixed;left:14px/);
  assert.match(html, /\.jumpdown\.on\{display:grid;opacity:1\}/);
  assert.match(html, /aria-label="Jump to the latest message"/);
});

test("it docks beside your newest message and glides message to message", () => {
  assert.match(html, /const newestUser=\(\)=>/);
  assert.match(html, /const r=last\.getBoundingClientRect\(\);\s*\n\s*y=r\.top\+r\.height\/2-20;/);
  // position eases toward the new spot instead of snapping
  assert.match(html, /jumpTop\+= \(ty-jumpTop\)\*/);
});

test("it only appears when there is something below the fold", () => {
  assert.match(html, /scroller\.scrollHeight-scroller\.clientHeight-scroller\.scrollTop>90/);
});

test("pressing it drops a bubble that splashes and takes you down", () => {
  assert.match(html, /function bubbleFall\(x,y,toY,/);
  assert.match(html, /mkDrop\(\{layer:'over',x,y,w:size,h:size/);
  assert.match(html, /updaters\.delete\(step\); drops\.delete\(b\);/);
  assert.match(html, /ripple\(b\.x,Math\.min\(toY,innerHeight-8\),1\.15\)/);
  assert.match(html, /function scrollToEnd\(ms=520\)/);
  assert.match(html, /requestAnimationFrame\(tick\)/);
  // reduced motion still gets there, instantly
  assert.match(html, /if\(calm\)\{ scroller\.scrollTop=to; return \}/);
});
