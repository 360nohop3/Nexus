import { test } from "node:test";
import assert from "node:assert/strict";
import { validateMessages, MAX_IMAGE_CHARS } from "../src/lib/messages.mjs";

const img = (extra = "AAAA") => "data:image/jpeg;base64," + extra;
const user = (text, ...urls) => ({
  role: "user",
  content: [
    { type: "text", text },
    ...urls.map((url) => ({ type: "image_url", image_url: { url } })),
  ],
});

test("plain text conversations still validate", () => {
  const r = validateMessages([
    { role: "system", content: "s" },
    { role: "user", content: "hello" },
  ]);
  assert.equal(r.images, 0);
  assert.equal(r.text, "hello");
  assert.equal(r.messages.length, 2);
});

test("accepts an image on the final user message", () => {
  const r = validateMessages([
    { role: "system", content: "s" },
    user("what is this?", img(), img("BBBB")),
  ]);
  assert.equal(r.images, 2);
  assert.equal(r.text, "what is this?");
  assert.equal(r.messages[1].content.length, 3);
});

test("rejects remote or non-image URLs", () => {
  for (const url of [
    "https://example.com/a.png",
    "http://169.254.169.254/x",
    "data:image/svg+xml;base64,AAAA",
    "data:text/html;base64,AAAA",
    "javascript:alert(1)",
  ])
    assert.ok(validateMessages([user("q", url)]).error, url);
});

test("rejects images outside the final user message", () => {
  assert.ok(validateMessages([user("q", img()), { role: "user", content: "x" }]).error);
  assert.ok(
    validateMessages([{ role: "assistant", content: [{ type: "text", text: "x" }, { type: "image_url", image_url: { url: img() } }] }]).error,
  );
  assert.ok(
    validateMessages([{ role: "system", content: [{ type: "text", text: "x" }, { type: "image_url", image_url: { url: img() } }] }]).error,
  );
});

test("limits image count, size and shape", () => {
  assert.ok(validateMessages([user("q", img(), img(), img(), img(), img())]).error);
  assert.ok(validateMessages([user("q", img("A".repeat(MAX_IMAGE_CHARS)))]).error);
  const a = img("A".repeat(1_300_000));
  assert.ok(validateMessages([user("q", a, a, a)]).error); // 3.9 MB combined
  assert.ok(validateMessages([user("   ", img())]).error); // needs a question
  assert.ok(validateMessages([{ role: "user", content: [{ type: "text", text: "only text" }] }]).error);
  assert.ok(validateMessages([{ role: "user", content: [{ type: "text", text: "q", extra: 1 }, { type: "image_url", image_url: { url: img() } }] }]).error);
  assert.ok(validateMessages([{ role: "user", content: [{ type: "text", text: "q" }, { type: "image_url", image_url: { url: img(), detail: "high" } }] }]).error);
});

test("rejects malformed input", () => {
  for (const m of [null, [], "x", [null], [{ role: "tool", content: "x" }], [{ role: "user", content: 5 }], [{ role: "user", content: "x".repeat(44001) }]])
    assert.ok(validateMessages(m).error);
});
