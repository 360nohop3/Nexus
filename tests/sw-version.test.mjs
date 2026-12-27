import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Shell assets are cached by the version string in public/sw.js, so the token
// and every test that pins it have to move together. This is the invariant that
// makes scripts/sw-bump.mjs safe: if a pin is stale, the suite says so instead of
// the deploy shipping a stale cache key.
const root = path.resolve(import.meta.dirname, "..");
const sw = fs.readFileSync(path.join(root, "public/sw.js"), "utf8");
const match = /const version='(nexus-shell-v(\d+)-[a-z0-9-]+-[A-Za-z0-9]{6,12}\.js)';/.exec(sw);

test("public/sw.js carries a well-formed version token", () => {
  assert.ok(match, "sw.js must declare `const version='nexus-shell-vNN-slug-token.js';`");
  assert.ok(Number(match[2]) >= 42, "the cache key only ever moves forward");
});

test("every pinned assertion agrees with the token", () => {
  const version = match[1];
  const files = fs.readdirSync(path.join(root, "tests")).filter((name) => name.endsWith(".mjs"));
  const stale = [];
  for (const name of files) {
    const text = fs.readFileSync(path.join(root, "tests", name), "utf8");
    for (const pin of text.matchAll(/nexus-shell-v\d+[A-Za-z0-9-]*/g)) {
      if (!version.startsWith(pin[0])) stale.push(`${name} → ${pin[0]}`);
    }
  }
  assert.deepEqual(stale, [], `stale pins (run npm run sw:bump -- <slug>): ${stale.join(", ")}`);
});

test("the bump script exists and is wired to a command", () => {
  const script = fs.readFileSync(path.join(root, "scripts/sw-bump.mjs"), "utf8");
  assert.match(script, /const version = `nexus-shell-v\$\{number \+ 1\}/);
  assert.match(script, /function check\(\)/);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.scripts["sw:bump"], "node scripts/sw-bump.mjs");
  assert.equal(pkg.scripts["sw:check"], "node scripts/sw-bump.mjs --check");
});
