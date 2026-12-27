import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("public/liquid-glass.html", "utf8");

test("the shell helpers survived the edits", () => {
  // el/esc/chip are used by every message, composer and sheet
  assert.equal((html.match(/function el\(html\)/g) || []).length, 1);
  // the global one (the MCP panel also has a local copy, which is fine)
  assert.match(html, /^const esc=s=>s\.replace\(\/\[&<>"\]\/g/m);
  assert.equal((html.match(/const chip=\(name,extra=''\)=>/g) || []).length, 1);
});

test("the jump-to-latest bubble exists and is real glass", () => {
  assert.match(html, /class="jumpdown" id="bJump" data-g="chrome"/);
  assert.match(html, /\.jumpdown\{position:fixed;left:14px;top:50%;z-index:4/);
  assert.match(html, /\.jumpdown\.on\{display:grid;opacity:1;pointer-events:auto\}/);
  assert.match(html, /@keyframes jumpbob/);
  assert.match(html, /aria-label="Jump to the latest message"/);
});

test("it rides left of whichever message you are looking at", () => {
  assert.match(html, /const myBubbles=\(\)=>\[\.\.\.thread\.querySelectorAll\('\.user'\)\]/);
  // the anchor is the message nearest the top of the view, so scrolling up
  // moves the bubble to the previous one
  assert.match(html, /const aim=vp\.top\+Math\.min\(vp\.height\*\.42,300\);/);
  assert.match(html, /let x=rect\?rect\.left-JUMP_SIZE-12:14;/);
  assert.match(html, /x=clamp\(x,10,Math\.max\(10,innerWidth-JUMP_SIZE-10\)\)/);
  // and it eases to the new spot instead of snapping
  assert.match(html, /jumpTop\+=\(spot\.y-jumpTop\)\*/);
  assert.match(html, /jumpLeft\+=\(spot\.x-jumpLeft\)\*/);
});

test("it never covers the header or the menu button", () => {
  assert.match(html, /const topBar=document\.querySelector\('header\.top'\)/);
  assert.match(html, /const floor=Math\.max\(vp\.top\+8,\(topBar\?topBar\.getBoundingClientRect\(\)\.bottom:vp\.top\)\+10\)/);
  assert.match(html, /const ceiling=Math\.max\(floor,roof-JUMP_SIZE-12\)/);
  assert.match(html, /y=clamp\(y,floor,ceiling\)/);
  // and it stays hidden when the strip between header and composer is too short
  assert.match(html, /return composer\.getBoundingClientRect\(\)\.top-hb>JUMP_SIZE\+40/);
});

test("it runs on its own frame loop, not the glass renderer", () => {
  assert.match(html, /function jumpFrame\(now\)\{/);
  assert.match(html, /requestAnimationFrame\(jumpFrame\);/);
  assert.match(html, /function jumpWanted\(\)\{/);
  assert.match(html, /scroller\.scrollHeight-scroller\.clientHeight-scroller\.scrollTop>40/);
});

test("pressing it drops a bubble that splashes and takes you down", () => {
  assert.match(html, /function bubbleFall\(x,y,toY,/);
  assert.match(html, /mkDrop\(\{layer:'over',x,y,w:size,h:size/);
  assert.match(html, /ripple\(b\.x,Math\.min\(toY,innerHeight-8\),1\.15\)/);
  assert.match(html, /driven by its own loop/);
  assert.match(html, /function scrollToEnd\(ms=520\)/);
  // reduced motion still gets there, instantly
  assert.match(html, /if\(calm\)\{ scroller\.scrollTop=to; return \}/);
});

test("the header has a history door that expands into a glass pill", () => {
  assert.match(html, /<symbol id="i-clock"/);
  assert.match(html, /id="bHist" aria-label="Chat history" title="History" aria-expanded="false"/);
  // pill card: round, then rounded-rect once open
  assert.match(html, /#hp\{position:fixed;z-index:6;right:12px/);
  assert.match(html, /#hp\.on\{display:block;transform:none;border-radius:34px/);
  // liquid: grows from a circle at the button, blurring in
  assert.match(html, /transform-origin:calc\(100% - 22px\) 0;transform:scale\(\.05\)/);
  assert.match(html, /filter:blur\(6px\)/);
});

test("the history pill shows real saved chats and restores them", () => {
  assert.match(html, /const KEY='nexus-premium-history-v1'/);
  assert.match(html, /class="hpitem" data-i="\$\{i\}"/);
  assert.match(html, /thread\.innerHTML=c\.html;/);
  assert.match(html, /pgMsgs=c\.msgs\.slice\(\);/);
  assert.match(html, /data-new>New chat</);
  // closes on outside click, Escape and resize
  assert.match(html, /if\(pop\.contains\(e\.target\)\|\|btn\.contains\(e\.target\)\) return;/);
  assert.match(html, /if\(open&&e\.key==='Escape'\)/);
  assert.match(html, /addEventListener\('resize',close\)/);
});
