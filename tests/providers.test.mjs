import assert from "node:assert/strict";
import test from "node:test";
import { search, readable } from "../src/lib/web.mjs";
test("missing results", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({}));
  assert.deepEqual(await search({ query: "empty" }), []);
});
test("text and feed charsets", () => {
  for (const mime of [
    "text/csv",
    "application/json",
    "application/xml",
    "application/rss+xml",
    "application/atom+xml",
  ])
    assert.equal(
      readable({
        type: mime + '; charset="iso-8859-1"',
        buffer: Buffer.from(" café ", "latin1"),
      }).text,
      "café",
    );
});
