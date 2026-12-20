import test from "node:test";
import assert from "node:assert/strict";
import { zipSync } from "fflate";
import { makeZip } from "../src/lib/sections.mjs";
import { processLocalFile } from "../public/zip-browser.mjs";

test("browser-local ZIP flow lists and opens a named text entry", async () => {
  const archive = makeZip([
    { name: "docs/readme.txt", content: "line one\nline two" },
  ]);
  const file = new File([archive], "bundle.zip", { type: "application/zip" });
  const listing = await processLocalFile(file, "show the ZIP contents");
  assert.match(listing.text, /docs\/readme.txt/);
  const opened = await processLocalFile(file, "read docs\/readme.txt");
  assert.match(opened.text, /line one/);
  assert.match(opened.text, /2 loaded/);
});

test("browser-local ZIP image entry previews and downloads without server vision", async () => {
  const previous = globalThis.window;
  let output;
  globalThis.window = {
    nexusOutput: (event) => {
      output = event;
    },
  };
  try {
    const archive = zipSync({
      "assets/logo.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]),
    });
    const file = new File([archive], "images.zip", { type: "application/zip" });
    const result = await processLocalFile(file, "read assets/logo.png");
    assert.match(result.text, /shown inline and available to download/);
    assert.equal(output.kind, "image");
    assert.equal(output.mime, "image/png");
    assert.equal(output.blob.type, "image/png");
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test("browser-local plain text reports exact line section", async () => {
  const file = new File(
    [Array.from({ length: 12 }, (_, n) => `row ${n + 1}`).join("\n")],
    "data.txt",
  );
  const section = await processLocalFile(file, "read lines 5-7");
  assert.match(section.text, /Lines 5-7 of 12 loaded/);
  assert.match(section.text, /row 5[\s\S]*row 7/);
});
test("S3–5 key files, numbering, basename and omitted paths", async () => {
  const archive = makeZip([
    { name: "README.md", content: "project notes" },
    { name: "package.json", content: "metadata" },
    { name: "src/app.py", content: "print(42)" },
    ...Array.from({ length: 12 }, (_, i) => ({
      name: `src/test${i}.py`,
      content: "pass",
    })),
  ]);
  const file = new File([archive], "code.zip");
  const read = async (q) => (await processLocalFile(file, q)).text;
  assert.match(
    await read("review this"),
    /3\. src\/app.py[\s\S]*project notes[\s\S]*metadata[\s\S]*print\(42\)/,
  );
  for (const q of ["open app.py and explain it", "open file 3"])
    assert.match(await read(q), /print\(42\)/);
  assert.match(
    await read("open all the .py files"),
    /Omitted from selection: src\/test9.py, src\/test10.py, src\/test11.py/,
  );
});
