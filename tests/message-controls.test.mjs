import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseHTML } from "linkedom";

// Four small promises made to the person using the chat: a sent message can be
// edited, the history pane stays short with the rest one tap away, a chat can be
// deleted, and a quiz only celebrates a clean sweep. Each one is checked here so
// a later refactor cannot quietly drop it.

const html = fs.readFileSync("public/liquid-glass.html", "utf8");

const { document, window } = parseHTML("<!doctype html><html><head></head><body></body></html>");
globalThis.document = document;
globalThis.Node = window.Node;
globalThis.HTMLElement = window.HTMLElement;
globalThis.HTMLTextAreaElement = window.HTMLTextAreaElement;
globalThis.Event = window.Event;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const { renderWidget } = await import("../public/widgets.mjs");

const click = (node) => node.dispatchEvent(new window.Event("click", { bubbles: true }));

/* ── editing a message already in the thread ───────────────────────────── */

test("every sent bubble carries its raw text and a rail of real controls", () => {
  assert.match(html, /function pgMsgActs\(\)\{/);
  assert.match(html, /class="msg-edit" data-edit aria-label="Edit message"/);
  assert.match(html, /class="msg-act" data-copyuser aria-label="Copy message"/);
  assert.match(html, /class="msg-act" data-regen aria-label="Regenerate from here"/);
  assert.match(html, /node\.dataset\.text=text;/);
  // the rail hangs off the bubble's own edge instead of a fixed offset
  assert.match(html, /\.msg-acts\{position:absolute;right:calc\(100% \+ 6px\);bottom:1px;display:flex/);
  assert.match(html, /\.user:hover \.msg-acts,\.user:focus-within \.msg-acts,\.msg-acts:focus-within\{opacity:\.9\}/);
  // both the live path and the restore path mount the same rail
  assert.equal((html.match(/\$\{pgMsgActs\(\)\}|el\(pgMsgActs\(\)\)/g) || []).length, 2);
  // no css-hidden control: every button is in the tab order by default
  assert.ok(!/data-copyuser[^>]*tabindex="-1"/.test(html));
});

test("older saved chats are back-filled with the pencil on restore", () => {
  assert.match(html, /function pgHydrateEdit\(\)\{/);
  assert.match(html, /if\(!b\.dataset\.text&&body\) b\.dataset\.text=body\.textContent;/);
  assert.match(html, /pgHydrateEdit\(\);\n  return true;/);
});

test("editing swaps in the composer, and sending truncates the thread", () => {
  assert.match(html, /function pgStartEdit\(bubble\)\{/);
  assert.match(html, /pgEdit=\{node:bubble\};/);
  // the bar tells the person what will be lost, and can be cancelled
  assert.match(html, /id="editbar" hidden/);
  assert.match(html, /<span>Everything after it will be replaced\.<\/span><button type="button" id="bEditCancel" aria-label="Cancel edit">✕<\/button>/);
  assert.match(html, /if\(\$\('#bEditCancel'\)\) \$\('#bEditCancel'\)\.onclick=\(\)=>window\.pgCancelEdit&&window\.pgCancelEdit\(\);/);
  // commit removes the edited message and everything after it, in DOM and in context
  assert.match(html, /function pgCommitEdit\(\)\{/);
  assert.match(html, /const after=nodes\.length-at-1;/);
  assert.match(html, /for\(const n of \[\.\.\.thread\.children\]\)\{ if\(n===cut\) dropping=true; if\(dropping\) n\.remove\(\); \}/);
  // context is trimmed by the same count from the tail, so a restored chat stays aligned
  assert.match(html, /pgMsgs=pgMsgs\.slice\(0,Math\.max\(0,pgMsgs\.length-after\)\);/);
  // and it runs before the send so the next turn continues the shortened chat
  assert.match(html, /e\.preventDefault\(\);\n  if\(window\.pgCommitEdit\) window\.pgCommitEdit\(\);\n  if\(window\.pgSendIntercept/);
});

test("editing is refused while a reply is running", () => {
  assert.match(html, /if\(pgSendOn\(\)\)\{ toast\('Wait for this reply to finish','var\(--amber\)'\); return \}/);
});

/* ── history: five rows, then More ─────────────────────────────────────── */

test("the history pane shows five chats and hides the rest behind More", () => {
  assert.match(html, /const PG_HISTORY_SHOWN=5;/);
  // the fold counts matches (so a search can show everything), and the More
  // button speaks in terms of what is actually hidden
  assert.match(html, /const cap=q\|\|pgHistoryAll\?matched\.length:Math\.min\(PG_HISTORY_SHOWN,matched\.length\);/);
  assert.match(html, /matched\.slice\(0,cap\)\.forEach\(\(\{c,i\}\)=>\{/);
  assert.match(html, /data-more aria-expanded=/);
  assert.match(html, /More — \$\{matched\.length-PG_HISTORY_SHOWN\} older chat\$\{matched\.length-PG_HISTORY_SHOWN===1\?'':\'s'\}/);
  assert.match(html, /\$\$\('\[data-more\]',p\)\.forEach\(b=>b\.onclick=\(\)=>\{ pgHistoryAll=!pgHistoryAll; pgRenderHistory\(\); \}\);/);
});

test("an expanded list folds back when it no longer needs the button", () => {
  assert.match(html, /if\(pgConvos\.length<=PG_HISTORY_SHOWN\) pgHistoryAll=false;/);
});

/* ── deleting a chat ───────────────────────────────────────────────────── */

test("each row has a delete control that asks for a second tap", () => {
  assert.match(html, /<button type="button" class="hdel" data-del="\$\{i\}" aria-label="Delete chat" title="Delete chat">/);
  assert.match(html, /if\(b\.dataset\.arm!=='1'\)\{/);
  assert.match(html, /b\.setAttribute\('aria-label','Tap again to delete'\);/);
  assert.match(html, /\.hdel\[data-arm="1"\]\{opacity:1;color:#fff;background:var\(--coral\)\}/);
  // the second tap drops it from the list, from storage, and re-renders
  assert.match(html, /pgConvos=pgConvos\.filter\(\(_,n\)=>n!==i\);/);
  assert.match(html, /pgSaveHistory\(\);\n    toast\(/);
  assert.match(html, /function pgSaveHistory\(\)\{\n  try\{ localStorage\.setItem\('nexus-premium-history-v1',JSON\.stringify\(pgConvos\)\); \}catch\{\}/);
});

test("opening a row is not the same tap as deleting it", () => {
  assert.match(html, /<div class="hrow\$\{c\.pinned/);
  assert.match(html, /class="item rise" data-h="\$\{i\}">/);
  assert.match(html, /e\.stopPropagation\(\);\n    if\(b\.dataset\.arm!=='1'\)\{/);
});

/* ── quiz confetti, only on a perfect run ──────────────────────────────── */

const QUIZ = {
  type: "quiz",
  title: "Basics",
  questions: [
    { q: "2+2?", options: ["3", "4"], answer: 1 },
    { q: "3+3?", options: ["6", "7"], answer: 0 },
  ],
};

function play(node, picks) {
  for (const i of picks) {
    click(node.querySelectorAll(".nxw-opt")[i]);
    click([...node.querySelectorAll(".nxw-btn")].find((b) => /Next|Finish/.test(b.textContent)));
  }
  return node;
}

test("a perfect quiz celebrates and says so", () => {
  const sent = [];
  const node = renderWidget(QUIZ, { send: (t) => sent.push(t) });
  play(node, [1, 0]);
  assert.match(node.textContent, /Score 2 \/ 2/);
  assert.match(node.textContent, /Perfect — every answer correct\./);
  assert.ok(node.querySelector(".nxw-perfect"), "the card is marked perfect");
  assert.ok(node.querySelector(".nxw-banner.nxw-perfect"), "the banner is marked perfect");
});

test("one wrong answer is not a celebration", () => {
  const node = renderWidget(QUIZ, { send() {} });
  play(node, [0, 0]);
  assert.match(node.textContent, /Score 1 \/ 2/);
  assert.match(node.textContent, /Answers you missed are in the recap below\./);
  assert.equal(node.querySelector(".nxw-perfect"), null);
});

test("confetti degrades safely where a canvas cannot animate", () => {
  const proto = window.Element.prototype;
  const rect = proto.getBoundingClientRect;
  proto.getBoundingClientRect = () => ({ width: 420, height: 320, top: 0, left: 0, right: 420, bottom: 320, x: 0, y: 0 });
  try {
    const node = renderWidget(QUIZ, { send() {} });
    assert.doesNotThrow(() => play(node, [1, 0]));
    // the words carry the result whether or not a canvas could be drawn
    assert.match(node.textContent, /Perfect — every answer correct\./);
    assert.equal(node.querySelector(".nxw-confetti"), null, "a canvas that cannot paint removes itself");
  } finally {
    proto.getBoundingClientRect = rect;
  }
});

test("the confetti is a one-shot canvas that cleans up after itself", () => {
  const widgets = fs.readFileSync("public/widgets.mjs", "utf8");
  assert.match(widgets, /const CONFETTI = \["#4fe3ff"/);
  assert.match(widgets, /canvas\.className = "nxw-confetti";/);
  assert.match(widgets, /canvas\.setAttribute\("aria-hidden", "true"\);/);
  assert.match(widgets, /prefers-reduced-motion: reduce/);
  // one burst, then it detaches
  assert.match(widgets, /if \(elapsed < 2600\) view\.requestAnimationFrame\(tick\);\n    else canvas\.remove\(\);/);
  // plain fills, no glow or blend mode
  assert.ok(!/shadowBlur|globalCompositeOperation|filter\s*=\s*"blur/.test(widgets), "confetti must stay plain");
  assert.match(widgets, /\.nxw-confetti\{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4/);
});

/* ── regenerate from here, and the honest stop ─────────────────────────── */

test("regenerate cuts the thread at that message and sends it again", () => {
  assert.match(html, /function pgCutAfter\(cut\)\{/);
  assert.match(html, /function pgRegenerate\(bubble\)\{/);
  assert.match(html, /if\(pgCutAfter\(bubble\)<0\) return false;/);
  assert.match(html, /pgLastUser=raw;\n  run\(\(\)=>converse\(raw\)\);/);
  // edit and regenerate share one truncation, so they cannot drift apart
  assert.match(html, /function pgCommitEdit\(\)\{[\s\S]{0,220}pgCutAfter\(cut\);/);
  assert.ok(!/pgMsgEdit_old/.test(html));
});

test("the waiting line tells the truth past twenty seconds", () => {
  assert.match(html, /:s<20\?'Still working — large requests take a moment\.'/);
  assert.match(html, /:`Still working — \$\{Math\.floor\(s\)\} s\. Tap stop if you need this back\.`/);
  assert.match(html, /node\.dataset\.slow=s>=20\?'1':'0';/);
});

test("stop is visible on the frame it is tapped, before the network is touched", () => {
  const body = html.slice(html.indexOf("function pgStop(){"), html.indexOf("function pgRetry(){"));
  const text = body.indexOf("Stopping now…");
  const abort = body.indexOf("pgAbort?.abort()");
  assert.ok(text > -1 && abort > -1);
  assert.ok(text < abort, "the waiting line changes before the fetch is aborted");
  assert.match(body, /pgSendRunState\(false\);/);
  assert.match(body, /w\.dataset\.slow='0';/);
});
