import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseHTML } from "linkedom";

// Saved chats were packed by cutting the HTML string at 120,000 characters: the
// oldest cards survived, the reply the person was reading disappeared, and the
// cut could land inside a tag. Whole messages are kept now, newest first.
const page = fs.readFileSync("public/liquid-glass.html", "utf8");
const source = page.slice(
  page.indexOf("const PG_PACK_MAX=120000;"),
  page.indexOf("function pgSaveConvo(title){"),
);

const { document } = parseHTML("<!doctype html><html><body></body></html>");

function load(html) {
  const thread = document.createElement("div");
  thread.innerHTML = html;
  const fn = new Function(
    "thread",
    "document",
    `${source}\nreturn {pgPackHtml, pgPackNodes, PG_PACK_MAX};`,
  )(thread, document);
  return { ...fn, thread };
}

const card = (tag, size) =>
  `<div class="card" data-tag="${tag}"><p>${tag}</p>${"z".repeat(size)}</div>`;

test("a small thread is saved exactly as it stands", () => {
  const html = card("one", 10) + card("two", 10);
  const { pgPackHtml } = load(html);
  assert.equal(pgPackHtml(), html);
});

test("an oversized thread keeps the newest messages, whole", () => {
  const parts = [];
  for (let i = 0; i < 12; i += 1) parts.push(card("m" + i, 20000));
  const { pgPackHtml, PG_PACK_MAX } = load(parts.join(""));
  const packed = pgPackHtml();
  assert.ok(packed.length <= PG_PACK_MAX, `packed to ${packed.length}`);
  assert.ok(packed.includes("m11"), "the last message survives");
  assert.ok(packed.includes("m10"), "and the one before it");
  assert.ok(!packed.includes('data-tag="m0"'), "the oldest is what goes");
  // every kept card is complete: the count of opening tags matches the closing
  assert.equal((packed.match(/<div/g) || []).length, (packed.match(/<\/div>/g) || []).length);
  assert.ok(packed.trim().endsWith("</div>"));
});

test("an oversized newest message is kept rather than saved empty", () => {
  const { pgPackNodes } = load("");
  const holder = document.createElement("div");
  holder.innerHTML = card("old", 10) + card("huge", 200000);
  const packed = pgPackNodes([...holder.children], 120000);
  assert.ok(packed.includes('data-tag="huge"'), "the newest message is never dropped");
  assert.ok(packed.length > 120000);
  assert.ok(!packed.includes('data-tag="old"'), "older messages give way");
  // a single message is also returned whole instead of as an empty thread
  const only = pgPackNodes([holder.children[1]], 120000);
  assert.ok(only.includes('data-tag="huge"'));
});

test("widget markup is still stripped before packing", () => {
  assert.match(page, /root\.querySelectorAll\('\[data-nxw-spec\]'\)\.forEach\(card=>\{ card\.innerHTML=''; \}\)/);
  assert.doesNotMatch(page, /html=html\.slice\(0,120000\)/);
});
