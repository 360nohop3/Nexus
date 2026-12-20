import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
test("all local shell references resolve", () => {
  for (const [file, pattern] of [
    ["workspace.html", /(?:href|src)="([^"]+)"/g],
    ["sw.js", /["'](\/[^"']+)["']/g],
    ["assets/index-BNwWW2Gw.css", /url\(["']?([^)'" ]+)/g],
  ]) {
    for (const [, url] of fs
      .readFileSync("public/" + file, "utf8")
      .split("self.addEventListener('activate'")[0]
      .matchAll(pattern)) {
      if (/^(data:|https?:|#)/.test(url)) continue;
      const local = path.resolve("/", path.dirname(file), url.split(/[?#]/)[0]);
      assert.ok(fs.existsSync("public" + local), local);
    }
  }
});
