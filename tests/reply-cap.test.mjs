import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// The server accepts at most 44,000 characters in one message, so a long reply
// made the *next* turn fail with "Invalid message history" — while the reply sat
// on screen looking fine. What is sent back is now capped; what is shown is not.
const page = fs.readFileSync("public/liquid-glass.html", "utf8");
const source = page.slice(
  page.indexOf("const PG_SEND_MAX=40000;"),
  page.indexOf("/* The send button is the run light"),
);

function load(messages) {
  const pgMsgs = messages.map((m, i) => ({ role: i % 2 ? "assistant" : "user", content: m }));
  const api = new Function(
    "pgMsgs",
    `${source}\nreturn {pgCapForApi, pgTrimMsgs, PG_SEND_MAX};`,
  )(pgMsgs);
  return api;
}

test("the cap in the shell is under the server's per-message limit", () => {
  const { PG_SEND_MAX } = load([]);
  assert.equal(PG_SEND_MAX, 40000);
  assert.ok(PG_SEND_MAX < 44000);
});

test("a short message goes through untouched", () => {
  const { pgCapForApi } = load([]);
  assert.equal(pgCapForApi("hello"), "hello");
  assert.equal(pgCapForApi("").length, 0);
});

test("a long reply keeps its opening and its ending, and says what was left out", () => {
  const { pgCapForApi } = load([]);
  const start = "START-OF-THE-ANSWER ";
  const end = " END-OF-THE-ANSWER";
  const long = start + "x".repeat(60000) + end;
  const capped = pgCapForApi(long);
  assert.ok(capped.length <= 40000, `capped to ${capped.length}`);
  assert.ok(capped.startsWith("START-OF-THE-ANSWER"));
  assert.ok(capped.endsWith("END-OF-THE-ANSWER"));
  assert.match(capped, /characters of this message were not sent back to the model/);
  assert.match(capped, /still on screen/);
});

test("history is built from the capped copies, and the total stays under budget", () => {
  const messages = [];
  for (let i = 0; i < 12; i += 1) messages.push((i % 2 ? "a" : "u") + i + ": " + "y".repeat(50000));
  const { pgTrimMsgs } = load(messages);
  const trimmed = pgTrimMsgs([]);
  assert.ok(trimmed.length >= 2);
  for (const message of trimmed) assert.ok(message.content.length <= 40000);
  const total = trimmed.reduce((sum, m) => sum + m.content.length, 0);
  assert.ok(total <= 90000, `total ${total} must fit the server's budget`);
});

test("the visible conversation is never what gets shortened", () => {
  // pgCapForApi is only ever applied to the copy sent, never to pgMsgs itself
  assert.match(source, /\.map\(m=>\(\{\.\.\.m,content:pgCapForApi\(m\.content\)\}\)\)/);
  assert.doesNotMatch(page, /pgMsgs\.push\([^)]*pgCapForApi/);
});
