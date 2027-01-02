import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  connectorTools,
  zipToCommitFiles,
} from "../src/lib/connectors.mjs";
import { intent } from "../src/lib/intent.mjs";
import { makeZip } from "../src/lib/sections.mjs";
import { toolDiagnostics } from "../src/lib/tools.mjs";

const binary = Buffer.from([0, 1, 2, 250, 251, 252, 10, 13]);

test("zipToCommitFiles unpacks entries byte-for-byte", () => {
  const zip = makeZip([
    { name: "index.html", content: "<h1>Hello</h1>" },
    { name: "assets/logo.bin", content: binary },
    { name: "src/app.js", content: "console.log(1)" },
  ]);
  const { files, skipped } = zipToCommitFiles(zip);
  assert.deepEqual(skipped, []);
  assert.deepEqual(
    files.map((f) => f.path),
    ["index.html", "assets/logo.bin", "src/app.js"],
  );
  assert.ok(files[1].content.equals(binary));
  assert.equal(files[0].content.toString(), "<h1>Hello</h1>");
});

test("zipToCommitFiles applies text edits and skips sensitive entries", () => {
  const zip = makeZip([
    { name: "index.html", content: "<title>Old</title>" },
    { name: ".env", content: "API_KEY=secret" },
    { name: "config/private-key.pem", content: "-----BEGIN-----" },
    { name: "notes.txt", content: "keep me" },
  ]);
  const { files, skipped } = zipToCommitFiles(zip, [
    { path: "index.html", content: "<title>New</title>" },
  ]);
  assert.deepEqual(
    files.map((f) => f.path),
    ["index.html", "notes.txt"],
  );
  assert.equal(files[0].content.toString(), "<title>New</title>");
  assert.deepEqual(skipped, [".env", "config/private-key.pem"]);
});

test("zipToCommitFiles fails clean on bad archives and bad edits", () => {
  assert.throws(
    () => zipToCommitFiles(Buffer.from("not a zip at all")),
    /not a ZIP archive/,
  );
  const zip = makeZip([{ name: "a.txt", content: "a" }]);
  assert.throws(
    () => zipToCommitFiles(zip, [{ path: "missing.txt", content: "x" }]),
    /missing\.txt/,
  );
  assert.throws(
    () =>
      zipToCommitFiles(zip, [
        { path: "a.txt", content: "1" },
        { path: "a.txt", content: "2" },
      ]),
    /Duplicate edit/,
  );
  const big = makeZip([
    { name: "big.bin", content: Buffer.alloc(900001, 7) },
  ]);
  assert.throws(() => zipToCommitFiles(big), /900 KB/);
  const many = makeZip(
    Array.from({ length: 101 }, (_, i) => ({
      name: `f${i}.txt`,
      content: "x",
    })),
  );
  assert.throws(() => zipToCommitFiles(many), /100 per commit/);
});

test("commit_zip_to_github registers with GitHub and diagnoses without", () => {
  delete process.env.GITHUB_TOKEN;
  delete process.env.NEXUS_GITHUB_TOKEN;
  assert.equal(
    toolDiagnostics().disabled.commit_zip_to_github,
    "Set GITHUB_TOKEN",
  );
  assert.ok(
    !connectorTools()
      .map((t) => t.spec.function.name)
      .includes("commit_zip_to_github"),
  );
  process.env.GITHUB_TOKEN = "test-token";
  try {
    assert.ok(
      connectorTools()
        .map((t) => t.spec.function.name)
        .includes("commit_zip_to_github"),
    );
    assert.equal(
      toolDiagnostics().disabled.commit_zip_to_github,
      undefined,
    );
  } finally {
    delete process.env.GITHUB_TOKEN;
  }
});

test("intent routes ZIP-to-GitHub requests to the unpacking tool", () => {
  assert.equal(
    intent("commit this zip to GitHub"),
    "commit_zip_to_github",
  );
  assert.equal(
    intent("unpack this archive into my repo"),
    "commit_zip_to_github",
  );
  assert.equal(
    intent("put this transfernow zip on github"),
    "commit_zip_to_github",
  );
  assert.equal(intent("commit this to GitHub"), "commit_to_github");
  assert.equal(intent("push it to my repo"), "commit_to_github");
});

test("wiring: executor, auto-approve connector, resolver, SW", () => {
  const src = fs.readFileSync("src/lib/connectors.mjs", "utf8");
  assert.match(src, /commit_zip_to_github: \(\{ args, files \}\)/);
  assert.match(src, /commit_zip_to_github: "github"/);
  assert.match(src, /resolveSharedFile\(args\.url\)/);
  assert.match(src, /toolName: "commit_zip_to_github"/);
  assert.match(
    fs.readFileSync("public/sw.js", "utf8"),
    /nexus-shell-v52-cancel-and-write-safety-8zroeQs/,
  );
});
