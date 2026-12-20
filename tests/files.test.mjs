import test from "node:test";
import assert from "node:assert/strict";
import {
  extract,
  direct,
  retrieve,
  vision,
  transcribe,
} from "../src/lib/files.mjs";
test("allowlist and link conversion", async () => {
  assert.match(direct("https://drive.google.com/file/d/abc/view"), /id=abc/);
  assert.equal(
    await extract({ name: "test.js", buffer: Buffer.from("yes") }, ""),
    "yes",
  );
  await assert.rejects(
    extract({ name: "bad.exe", buffer: Buffer.from("hi") }, ""),
    /Unsupported/,
  );
});
test("vision, speech and retrieval", async (t) => {
  process.env.OPENAI_API_KEY = "mock";
  process.env.QDRANT_URL = "https://example.org";
  let deleted = false;
  t.mock.method(globalThis, "fetch", async (url, o) => {
    if (o.method === "DELETE") deleted = true;
    return Response.json({
      choices: [{ message: { content: "photo" } }],
      text: "audio",
      data: Array(12).fill({ embedding: [1] }),
      result: { points: [{ id: 1 }] },
    });
  });
  assert.equal(await vision(["image"], "describe"), "photo");
  assert.equal(await transcribe(Buffer.from("a"), "a.wav"), "audio");
  assert.match(await retrieve("x".repeat(13000), "x"), /Retrieved/);
  assert.ok(deleted);
});
