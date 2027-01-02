import test from "node:test";
import assert from "node:assert/strict";
import { validateMessages } from "../src/lib/messages.mjs";

// A numeric content used to fall through to the image branch and be answered
// with "Images can only be attached to your latest message." — a description of
// a problem the caller never had.
test("a numeric message says the text must be a string", () => {
  for (const content of [42, 0, true, { text: "hi" }, null]) {
    const result = validateMessages([{ role: "user", content }]);
    assert.equal(typeof result.error, "string", String(content));
    assert.match(result.error, /Message text must be a string/);
    assert.doesNotMatch(result.error, /image/i);
  }
});

test("the image rule still speaks for images", () => {
  const early = validateMessages([
    { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,AA" } }] },
    { role: "assistant", content: "sure" },
    { role: "user", content: "and this" },
  ]);
  assert.equal(typeof early.error, "string");
  assert.match(early.error, /Images can only be attached to your latest message/);
  // a well-formed string message is untouched
  const plain = validateMessages([
    { role: "user", content: "hello" },
    { role: "assistant", content: "hi" },
  ]);
  assert.equal(plain.error, undefined);
});
