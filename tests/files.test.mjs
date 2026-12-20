import test from "node:test";
import assert from "node:assert/strict";
import { zipSync } from "fflate";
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

test("server ZIP entry reads require exact paths and report missing entries specifically", async () => {
  const archive = Buffer.from(zipSync({ "README.txt": new TextEncoder().encode("line one\\nline two") }));
  const fakeResolve = async (url) => ({ url, name: "project.zip", type: "application/zip", buffer: archive });
  const read = fileTool("read ZIP entry", fakeResolve);
  await assert.rejects(read.run({ url: "https://drive.google.com/file/d/fixture/view", entry: "readme.txt" }, () => {}), /ZIP entry not found: readme.txt/);
  const result = await read.run({ url: "https://drive.google.com/file/d/fixture/view", entry: "README.txt" }, () => {});
  assert.match(result.text, /line one/);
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
