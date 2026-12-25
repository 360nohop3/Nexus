import test from "node:test";
import assert from "node:assert/strict";
import {
  parseEnvFile,
  serializeEnv,
  generateAccessKey,
  OPTIONAL_CONNECTOR_VARS,
} from "../scripts/setup.mjs";

test("setup env helpers round-trip values, quotes and comments", () => {
  const vars = parseEnvFile('# comment\nA=1\nB="two words"\nC=\nBAD LINE\nD=three\n');
  assert.equal(vars.get("A"), "1");
  assert.equal(vars.get("B"), "two words");
  assert.equal(vars.get("C"), "");
  assert.equal(vars.get("D"), "three");
  assert.equal(vars.has("BAD"), false);
  assert.deepEqual([...parseEnvFile(serializeEnv(vars)).entries()], [...vars.entries()]);
  assert.match(serializeEnv(new Map([["X", "a b"]])), /^X="a b"$/m);
});

test("generated access keys are long, url-safe and unique", () => {
  const a = generateAccessKey();
  const b = generateAccessKey();
  assert.ok(a.length >= 24 && b.length >= 24 && a !== b);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
});

test("setup wizard offers every connector variable", () => {
  const offered = OPTIONAL_CONNECTOR_VARS.map(([name]) => name);
  for (const name of [
    "GITHUB_TOKEN",
    "VERCEL_TOKEN",
    "NETLIFY_SITE_ID",
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEON_CONNECTION_STRING",
    "CLOUDFLARE_ZONE_ID",
    "SENTRY_ORG",
    "RENDER_SERVICE_ID",
    "HUGGINGFACE_TOKEN",
    "GITHUB_OAUTH_CLIENT_ID",
    "GITHUB_OAUTH_CLIENT_SECRET",
    "NEXUS_SESSION_SECRET",
  ])
    assert.ok(offered.includes(name), name);
});
