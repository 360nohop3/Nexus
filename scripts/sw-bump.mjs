#!/usr/bin/env node
// Bump the service-worker cache token, and every test that pins it, in one
// step. Shell assets (the page, nexus.js, the widget renderer, the chart
// engine) are cached by version, so a change without a bump means returning
// visitors keep the old file for a week. Forgetting the pinned assertions in
// the tests is the other half of that failure, so both move together here.
//
//   npm run sw:bump -- <slug>          bump to the next version with a slug
//   npm run sw:bump -- --check         verify only, exit 1 when pins disagree
//
// The token is random and short: it exists to make the cache key unique, not
// to be remembered.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const ROOT = path.resolve(import.meta.dirname, "..");
const SW = path.join(ROOT, "public/sw.js");
const VERSION_RE = /const version='(nexus-shell-v(\d+)-[a-z0-9-]+-[A-Za-z0-9]{6,12}\.js)';/;
const PIN_RE = /nexus-shell-v\d+[A-Za-z0-9-]*/g;
const TEST_DIR = path.join(ROOT, "tests");

const tests = fs
  .readdirSync(TEST_DIR)
  .filter((name) => name.endsWith(".mjs"))
  .map((name) => path.join(TEST_DIR, name));

function readVersion() {
  const source = fs.readFileSync(SW, "utf8");
  const match = VERSION_RE.exec(source);
  if (!match) throw Error("public/sw.js has no `const version='nexus-shell-vNN-slug-token.js';` line");
  return { source, version: match[1], number: Number(match[2]) };
}

function pins() {
  const found = [];
  for (const file of tests) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(PIN_RE)) {
      found.push({ file, pin: match[0] });
    }
  }
  return found;
}

function check() {
  const { version } = readVersion();
  const stale = pins().filter(({ pin }) => !version.startsWith(pin));
  for (const { file, pin } of stale) {
    console.error(`${path.relative(ROOT, file)} pins ${pin} but public/sw.js is ${version}`);
  }
  if (stale.length) {
    console.error(`\nRun: npm run sw:bump -- <slug>`);
    return 1;
  }
  console.log(`sw token and ${pins().length} pinned assertions agree: ${version}`);
  return 0;
}

function bump(slug) {
  const clean = String(slug || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!clean) {
    console.error("A slug is required: npm run sw:bump -- <slug>");
    return 1;
  }
  const { source, number } = readVersion();
  const token = randomBytes(5).toString("base64url").replace(/[^A-Za-z0-9]/g, "").slice(0, 8);
  const version = `nexus-shell-v${number + 1}-${clean}-${token}.js`;
  const base = version.replace(/\.js$/, "");
  fs.writeFileSync(SW, source.replace(VERSION_RE, `const version='${version}';`));
  let touched = 0;
  for (const file of tests) {
    const text = fs.readFileSync(file, "utf8");
    const next = text.replace(PIN_RE, base);
    if (next !== text) {
      fs.writeFileSync(file, next);
      touched += 1;
    }
  }
  console.log(`bumped to ${version}`);
  console.log(`rewrote pinned assertions in ${touched} test file(s)`);
  console.log("now run: npm test && npm run lint");
  return 0;
}

const arg = process.argv.slice(2)[0];
process.exit(arg === "--check" || arg === "check" ? check() : bump(arg));
