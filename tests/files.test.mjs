import test from "node:test";
import assert from "node:assert/strict";
import {
  extract,
  direct,
  retrieve,
  vision,
  transcribe,
  fileTool,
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
test("fetch_file supports exact ZIP paging, nested paths and bounded search arguments", () => {
  const fetchFile = fileTool("search a public ZIP");
  assert.equal(
    fetchFile.validate({ url: "https://example.org/archive.zip", entry_start: 51, search: "needle" }),
    true,
  );
  assert.equal(
    fetchFile.validate({ url: "https://example.org/archive.zip", search: "x".repeat(201) }),
    false,
  );
});

test("ZIP image entries remain available without OPENAI_API_KEY", async () => {
  const previous = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    let output;
    const message = await extract(
      { name: "logo.png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
      "Describe the image",
      { emit: (event) => { output = event.artifact; } },
    );
    assert.match(message, /Image analysis is not configured/);
    assert.equal(output.kind, "image");
    assert.equal(output.mime, "image/png");
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  }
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
