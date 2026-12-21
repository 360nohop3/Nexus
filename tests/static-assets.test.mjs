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
test("shell theme is white/blue + AMOLED black and loads after the bundle CSS", () => {
  const css = fs.readFileSync("public/nexus.css", "utf8");
  const shell = fs.readFileSync("public/workspace.html", "utf8");
  assert.ok(
    shell.indexOf("/assets/index-BNwWW2Gw.css") <
      shell.indexOf('href="/nexus.css"'),
    "nexus.css must load after the bundle stylesheet so theme overrides win",
  );
  assert.match(css, /\.app \{[^}]*--bg: #000000;/s);
  assert.match(css, /\.app \{[^}]*--accent: #2f6bff;/s);
  assert.match(css, /\.app\.light \{[^}]*--accent: #1f5cff;/s);
  assert.match(css, /\.app\.light \{[^}]*--bg: #f7f9fc;/s);
  assert.doesNotMatch(css, /92e6c8|98e9cd|85e7c4|81e6c4|106b54|8ee5c6/i);
  const icon = fs.readFileSync("public/icon.svg", "utf8");
  assert.match(icon, /#2f6bff/);
  assert.doesNotMatch(icon, /8ee5c6/i);
  assert.match(
    fs.readFileSync("public/manifest.webmanifest", "utf8"),
    /"background_color":"#000000"/,
  );
  assert.match(
    fs.readFileSync("public/sw.js", "utf8"),
    /nexus-shell-v8-blue-amoled/,
  );
});
