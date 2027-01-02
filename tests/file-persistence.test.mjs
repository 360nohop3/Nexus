import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

// Regression guard for "files the AI made vanish on reload/redeploy":
// generated artifacts were kept only in page memory (state.outputs Map +
// panel DOM), so any fresh page emptied the Files panel. They must be
// persisted in IndexedDB, restored on load, and rehydrated into the
// owning chat's outputs for later turns.
const nexus = fs.readFileSync("public/nexus.js", "utf8");

test("generated files persist in IndexedDB and restore on load", () => {
  assert.match(nexus, /const GENERATED_DB = "nexus-generated-files"/);
  assert.match(nexus, /async function persistGeneratedFile\(record\)/);
  assert.match(nexus, /async function loadGeneratedFiles\(\)/);
  assert.match(nexus, /async function restoreGeneratedFiles\(\)/);
  assert.match(
    nexus,
    /void restoreGeneratedFiles\(\)\.then\(\s*\n\s*\(\) => resumeActiveRun\(\)/,
  );
  // Restored items render quietly: no panel pop-open, no scroll hijack.
  assert.match(nexus, /if \(!_restore\) \{\s*\n\s*showPanel\(true\)/);
  assert.match(nexus, /_restore: true, _id: r\.id/);
});

test("live outputs are saved; dismiss and eviction forget them", () => {
  assert.match(nexus, /persistGeneratedFile\(\{\s*\n\s*id: storeId/);
  assert.match(nexus, /forgetGeneratedFiles\(\(r\) => r\.id === storeId\)/);
  assert.match(nexus, /void forgetGeneratedByChatName\(state\.chat, oldest\)/);
  // Caps: newest 30 records, 24 MiB counted bytes.
  assert.match(nexus, /25165824/);
  assert.match(nexus, /rows\.length >= 30/);
});

test("persisted outputs rehydrate the owning chat for later turns", () => {
  assert.match(nexus, /\.\.\.e\.artifact, name, chat: state\.chat/);
  assert.match(
    nexus,
    /if \(!contexts\.has\(chat\)\) \{\s*\n\s*try \{\s*\n\s*const restored = \(await loadGeneratedFiles\(\)\)\.filter\(/,
  );
  assert.match(nexus, /r\.chat === chat && typeof r\.data === "string"/);
  assert.match(nexus, /chat: state\.chat \}\);/);
});

test("persistence ships with a fresh service-worker cache version", () => {
  const sw = fs.readFileSync("public/sw.js", "utf8");
  assert.match(sw, /nexus-shell-v52-cancel-and-write-safety-8zroeQs/);
});
