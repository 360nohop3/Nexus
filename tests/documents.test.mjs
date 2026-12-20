import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { zipSync, strToU8 } from "fflate";
import { extract } from "../src/lib/files.mjs";
import { TEXT_EXTENSIONS } from "../src/lib/sections.mjs";
test("browser extension sets equal server", () => {
  for (const f of [
    "public/nexus.js",
    "public/zip-browser.mjs",
    "src/lib/sections.mjs",
  ])
    assert.deepEqual(
      readFileSync(f, "utf8")
        .match(/TEXT_EXTENSIONS =\s*"([^"]+)"/)[1]
        .split(" "),
      TEXT_EXTENSIONS,
    );
});
for (const [ext, path, text] of [
  ["pptx", "ppt/slides/slide1.xml", "<a:t>hello</a:t>"],
  ["xlsx", "xl/worksheets/sheet1.xml", "<row><c><v>hello</v></c></row>"],
  ["odt", "content.xml", "<text:p>hello</text:p>"],
  [
    "ods",
    "content.xml",
    "<table:table-row><cell>hello</cell></table:table-row>",
  ],
  ["epub", "body.xhtml", "<p>hello</p>"],
  ["ipynb", null, '{"cells":[{"source":["hello"]}]}'],
  ["rtf", null, "{\\rtf1 hello}"],
])
  test("read " + ext, async () => {
    const buffer = Buffer.from(
      path ? zipSync({ [path]: strToU8(text) }) : text,
    );
    assert.equal(await extract({ name: "test." + ext, buffer }), "hello");
  });
import { registry } from "../src/lib/tools.mjs";
test("binary document creation is gated, strict and readable", async () => {
  const find = () =>
    registry("").find((t) => t.spec.function.name === "create_document");
  delete process.env.NEXUS_DOCUMENTS;
  assert.equal(find(), undefined);
  process.env.NEXUS_DOCUMENTS = "1";
  const tool = find();
  try {
    for (const format of ["docx", "xlsx", "pdf"]) {
      const args = { name: "Report", content: "hello", format };
      assert.ok(tool.validate(args));
      assert.ok(!tool.validate({ ...args, extra: true }));
      assert.ok(!tool.validate({ ...args, name: "../file" }));
      let file;
      await tool.run(args, (e) => (file = e.artifact));
      const buffer = Buffer.from(file.data, "base64");
      assert.ok(buffer.length <= 2000000);
      assert.match(await extract({ buffer, name: file.name }), /hello/);
    }
  } finally {
    delete process.env.NEXUS_DOCUMENTS;
  }
});
import { retrieve } from "../src/lib/files.mjs";
test("incomplete embedding response falls back without indexing", async (t) => {
  process.env.OPENAI_API_KEY = "test";
  process.env.QDRANT_URL = "https://example.invalid";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json({ data: [{ embedding: [1] }] });
  });
  try {
    assert.match(
      await retrieve("x".repeat(15000) + " needle", "needle"),
      /needle/,
    );
    assert.equal(calls, 1);
  } finally {
    delete process.env.OPENAI_API_KEY;
    delete process.env.QDRANT_URL;
  }
});
