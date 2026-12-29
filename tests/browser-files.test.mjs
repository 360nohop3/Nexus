import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, zipSync } from "fflate";
import { makeZip } from "../src/lib/sections.mjs";
import { editLocalZip, processLocalFile, pythonArchiveMount } from "../public/zip-browser.mjs";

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

test("ZIP manifest includes directory entries and entry numbers remain accurate", async () => {
  const archive = zipSync({
    "folder/": new Uint8Array(),
    "folder/item.txt": new TextEncoder().encode("entry two"),
  });
  const file = new File([archive], "dirs.zip");
  const listing = await processLocalFile(file, "list entries");
  assert.match(listing.text, /1\. directory · 0 B · folder\//);
  assert.match(listing.text, /2\. file · 9 B · folder\/item\.txt/);
  const opened = await processLocalFile(file, "read entry 2");
  assert.match(opened.text, /entry two/);
  await assert.rejects(processLocalFile(file, "read entry 1"), /directory/);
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
    /3\. file · 9 B · src\/app.py[\s\S]*project notes[\s\S]*metadata[\s\S]*print\(42\)/,
  );
  for (const q of ["open app.py and explain it", "open file 3"])
    assert.match(await read(q), /print\(42\)/);
  assert.match(
    await read("open all the .py files"),
    /Omitted from automatic previews: src\/test9.py, src\/test10.py, src\/test11.py/,
  );
});

test("200-entry ZIP manifests can be paged and searched without truncation", async () => {
  const archive = makeZip(Array.from({ length: 220 }, (_, i) => ({
    name: `src/item-${String(i + 1).padStart(3, "0")}.txt`,
    content: `value ${i + 1}`,
  })));
  const file = new File([archive], "large.zip");
  const first = await processLocalFile(file, "list ZIP entries");
  const page = await processLocalFile(file, "list entries 151-200");
  const found = await processLocalFile(file, "search for item-199");
  const contentFound = await processLocalFile(file, "search the archive for value 199");
  assert.match(first.text, /220 files/);
  assert.match(first.text, /item-001\.txt/);
  assert.doesNotMatch(first.text, /item-051\.txt/);
  assert.match(page.text, /Entries 151-200/);
  assert.match(page.text, /item-200\.txt/);
  assert.match(found.text, /item-199\.txt/);
  assert.match(contentFound.text, /item-199\.txt:1: value 199/);
});

test("Python archive mount exports safe text files within its explicit cap", async () => {
  const archive = zipSync({
    "src/readme.txt": new TextEncoder().encode("hello from archive"),
    "assets/raw.bin": new Uint8Array([0, 1, 2]),
    "large.txt": new Uint8Array(200),
  });
  const file = new File([archive], "python.zip");
  const mount = await pythonArchiveMount(file, 80);
  assert.equal(mount.totalTextFiles, 2);
  assert.equal(mount.files.length, 1);
  assert.equal(mount.files[0].name, "src/readme.txt");
  assert.match(mount.files[0].content, /hello from archive/);
  assert.equal(mount.omitted, 1);
});

test("one-level nested ZIP entries can be listed and read by qualified path", async () => {
  const inner = zipSync({ "docs/inside.txt": new TextEncoder().encode("nested payload") });
  const outer = zipSync({
    "nested.zip": inner,
    "outer.txt": new TextEncoder().encode("outer payload"),
  });
  const file = new File([outer], "nested-bundle.zip");
  const listing = await processLocalFile(file, "list nested.zip contents");
  assert.match(listing.text, /docs\/inside\.txt/);
  const opened = await processLocalFile(file, "read nested.zip!docs/inside.txt");
  assert.match(opened.text, /nested payload/);
  await assert.rejects(
    processLocalFile(file, "read nested.zip!../outer.txt"),
    /unsafe/,
  );
});

test("local ZIP edits replace, add and rename while preserving untouched entry bytes", async () => {
  const original = zipSync({
    "keep.bin": new Uint8Array([0, 1, 2, 255]),
    "docs/old.txt": new TextEncoder().encode("old"),
    "replace.txt": new TextEncoder().encode("before"),
  });
  const file = new File([original], "source.zip");
  const result = await editLocalZip(file, [
    { type: "replace", path: "replace.txt", content: "after" },
    { type: "add", path: "new.txt", content: "added" },
    { type: "rename", path: "docs/old.txt", to: "docs/renamed.txt" },
  ]);
  const rebuilt = unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
  assert.deepEqual([...rebuilt["keep.bin"]], [0, 1, 2, 255]);
  assert.equal(new TextDecoder().decode(rebuilt["replace.txt"]), "after");
  assert.equal(new TextDecoder().decode(rebuilt["new.txt"]), "added");
  assert.equal(new TextDecoder().decode(rebuilt["docs/renamed.txt"]), "old");
  assert.equal(Object.hasOwn(rebuilt, "docs/old.txt"), false);
  assert.deepEqual(result.unchanged, ["keep.bin"]);
  await assert.rejects(
    editLocalZip(file, [{ type: "add", path: "../escape.txt", content: "bad" }]),
    /unsafe/,
  );
});

test("a long attached script arrives whole, not as its first 250 lines", async () => {
  const rows = Array.from({ length: 900 }, (_, n) => `// row ${n + 1}`);
  const file = new File([rows.join("\n")], "game.js");
  const section = await processLocalFile(file, "review this file");
  assert.match(section.text, /Lines 1-900 of 900 loaded/);
  assert.match(section.text, /\/\/ row 900/);
  assert.equal(section.text.includes("ask for lines"), false);
});

test("a file past the message budget states the exact missing range and serves it next turn", async () => {
  const rows = Array.from({ length: 4000 }, (_, n) => `row ${n + 1} ${"x".repeat(20)}`);
  const file = new File([rows.join("\n")], "big.txt");
  const first = (await processLocalFile(file, "review this file")).text;
  const header = first.split("\n")[0];
  assert.match(header, /of 4000 loaded \(\d+ of \d+ characters\)/);
  assert.match(header, /ask for lines \d+-\d+ to continue/);
  const next = Number(header.match(/ask for lines (\d+)-/)[1]);
  assert.equal(next > 1, true);
  const more = (await processLocalFile(file, `read lines ${next}-${next + 9}`)).text;
  assert.match(more, new RegExp(`Lines ${next}-${next + 9} of 4000 loaded`));
  assert.match(more, new RegExp(`row ${next} `));
});
