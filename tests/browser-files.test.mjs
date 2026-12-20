import test from "node:test";
import assert from "node:assert/strict";
import { makeZip } from "../src/lib/sections.mjs";
import { processLocalFile } from "../public/zip-browser.mjs";

test("browser-local ZIP flow lists and opens a named text entry", async () => {
  const archive = makeZip([{ name: "docs/readme.txt", content: "line one\nline two" }]);
  const file = new File([archive], "bundle.zip", { type: "application/zip" });
  const listing = await processLocalFile(file, "show the ZIP contents");
  assert.match(listing.text, /docs\/readme.txt/);
  const opened = await processLocalFile(file, "read docs\/readme.txt");
  assert.match(opened.text, /line one/);
  assert.match(opened.text, /2 loaded/);
});

test("browser-local plain text reports exact line section", async () => {
  const file = new File([Array.from({ length: 12 }, (_, n) => `row ${n + 1}`).join("\n")], "data.txt");
  const section = await processLocalFile(file, "read lines 5-7");
  assert.match(section.text, /Lines 5-7 of 12 loaded/);
  assert.match(section.text, /row 5[\s\S]*row 7/);
});
