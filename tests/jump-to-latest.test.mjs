import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("public/liquid-glass.html", "utf8");

test("the shell helpers are all present exactly once", () => {
  assert.equal((html.match(/function el\(html\)/g) || []).length, 1);
  assert.match(html, /^const esc=s=>s\.replace\(\/\[&<>"\]\/g/m);
  assert.equal((html.match(/const chip=\(name,extra=''\)=>/g) || []).length, 1);
});

test("the jump bubble exists and only forms when the chat is idle", () => {
  assert.match(html, /class="jumpdown" id="bJump" aria-label="Jump to the latest message"/);
  assert.match(html, /\.jumpdown\{position:fixed;left:14px;top:50%;z-index:4/);
  // it gathers out of dust: invisible until `.formed` is added
  assert.match(html, /#bJump\.on\{animation:none;opacity:0;pointer-events:none/);
  assert.match(html, /#bJump\.on\.formed\{opacity:1;pointer-events:auto\}/);
  assert.match(html, /b\.classList\.add\('formed'\)/);
  assert.match(html, /now-last<3000/);
  // and it re-hides while Nexus is working
  assert.match(html, /document\.body\.classList\.contains\('busy'\)/);
  assert.match(html, /body\.classList\.toggle\('busy',on\)/);
});

test("it rides left of whichever message you are looking at", () => {
  assert.match(html, /const myBubbles=\(\)=>\[\.\.\.thread\.querySelectorAll\('\.user'\)\]/);
  assert.match(html, /const aim=vp\.top\+Math\.min\(vp\.height\*\.42,300\);/);
  assert.match(html, /let x=rect\?rect\.left-JUMP_SIZE-12:14;/);
  assert.match(html, /jumpTop\+=\(spot\.y-jumpTop\)\*/);
});

test("it never covers the header or the menu button", () => {
  assert.match(html, /const topBar=document\.querySelector\('header\.top'\)/);
  assert.match(html, /const floor=Math\.max\(vp\.top\+8,\(topBar\?topBar\.getBoundingClientRect\(\)\.bottom:vp\.top\)\+10\)/);
  assert.match(html, /y=clamp\(y,floor,Math\.max\(floor,roof-JUMP_SIZE-12\)\)/);
  assert.match(html, /return composer\.getBoundingClientRect\(\)\.top-hb>JUMP_SIZE\+40/);
});

test("it runs on its own frame loop and taps drop a bubble", () => {
  assert.match(html, /function jumpFrame\(now\)\{/);
  assert.match(html, /requestAnimationFrame\(jumpFrame\);/);
  assert.match(html, /function bubbleFall\(x,y,toY,/);
  assert.match(html, /mkDrop\(\{layer:'over',x,y,w:size,h:size/);
  assert.match(html, /function scrollToEnd\(ms=520\)/);
  assert.match(html, /if\(calm\)\{ scroller\.scrollTop=to; return \}/);
});

test("the Chats pill opens a liquid history sheet", () => {
  assert.match(html, /<button id="bPill" type="button" aria-label="Chat history"/);
  assert.match(html, /const btn=document\.getElementById\('bPill'\)/);
  assert.match(html, /pop\.id='hs'/);
  // the window is a clip-path polygon whose bottom edge sags while it moves
  assert.match(html, /pop\.style\.clipPath=`polygon\(\$\{p\.join\(','\)\}\)`/);
  assert.match(html, /const amp=calm\?0:n===2\?70:n\?34:14;/);
  // tapping a row pours liquid through it, then restores the chat
  assert.match(html, /function pour\(row,e,done\)/);
  assert.match(html, /thread\.innerHTML=freshChartIds\(c\.html\);/);
  assert.match(html, /pgMsgs=Array\.isArray\(c\.msgs\)\?c\.msgs\.slice\(\):\[\];/);
  // the pill toggles, and outside taps close it
  assert.match(html, /btn\.onclick=\(\)=>go\(state\?0:1\)/);
  assert.match(html, /if\(state!==1\|\|pop\.contains\(e\.target\)\|\|btn\.contains\(e\.target\)\) return;/);
  assert.match(html, /if\(e\.key==='Escape'&&state\) go\(0\)/);
});

test("history save is per-conversation and survives quota pressure", () => {
  assert.match(html, /const id=\(first&&first\.dataset\.cid\)\|\|/);
  assert.match(html, /pgConvos=pgConvos\.slice\(0,50\)/);
  assert.match(html, /while\(pgConvos\.length\)\{/);
  assert.match(html, /if\(Array\.isArray\(v\)\) pgConvos=v\.filter/);
});

test("the chat fades at both ends above the thread layer", () => {
  assert.match(html, /body\.chat::before\{top:0;height:calc\(env\(safe-area-inset-top\) \+ 72px\)/);
  assert.match(html, /body\.chat::after\{bottom:0;height:calc\(var\(--ch\) \+ 4px\)/);
});
