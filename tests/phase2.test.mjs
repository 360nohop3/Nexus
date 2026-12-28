import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Readable } from "node:stream";
import { accountsEnabled } from "../src/lib/db.mjs";
import {
  AUTOAPPROVE_CONNECTORS,
  hashSessionToken,
  validateVaultFields,
  VAULT_CONNECTORS,
} from "../src/lib/accounts.mjs";
import {
  createOAuthState,
  readOAuthState,
  verifyOAuthState,
} from "../src/lib/github-oauth.mjs";
import me from "../src/pages/api/auth/me.js";
import tokens from "../src/pages/api/auth/tokens.js";
import autoapprove from "../src/pages/api/auth/autoapprove.js";
import logout from "../src/pages/api/auth/logout.js";

// This file runs in its own process: start from a dormant (no DB)
// environment, exactly like production before DATABASE_URL is set.
for (const k of ["DATABASE_URL", "NEON_CONNECTION_STRING", "NEXUS_ACCESS_KEY"])
  delete process.env[k];

function response() {
  return {
    statusCode: 200,
    headers: {},
    status(n) {
      this.statusCode = n;
      return this;
    },
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end(v) {
      this.data = v;
    },
    json(v) {
      this.data = v;
      return this;
    },
  };
}
async function call(fn, { method = "POST", headers = {}, data = "" } = {}) {
  const res = response();
  const req = Object.assign(Readable.from([Buffer.from(data)]), {
    method,
    headers: { host: "localhost", "x-nexus": "1", ...headers },
    query: {},
    body: undefined,
  });
  await fn(req, res);
  return res;
}

test("accounts stay dormant without a database URL", async () => {
  assert.equal(accountsEnabled(), false);
  const meRes = await call(me, { method: "GET" });
  assert.equal(meRes.statusCode, 200);
  assert.equal(meRes.data.enabled, false);
  assert.equal(meRes.data.user, null);
  assert.equal(typeof meRes.data.signIn, "object", "the panel learns which providers exist");

  const tokRes = await call(tokens, {
    method: "POST",
    data: JSON.stringify({ connector: "vercel", fields: { vercel: "x" } }),
  });
  assert.equal(tokRes.statusCode, 503);
  assert.match(tokRes.data.error, /DATABASE_URL/);

  const autoRes = await call(autoapprove, {
    method: "POST",
    data: JSON.stringify({ connector: "vercel", enabled: true }),
  });
  assert.equal(autoRes.statusCode, 503);

  const outRes = await call(logout, { method: "POST", data: "{}" });
  assert.equal(outRes.statusCode, 200);
  assert.deepEqual(outRes.data, { ok: true });
});

test("accountsEnabled flips on DATABASE_URL / NEON_CONNECTION_STRING", () => {
  try {
    process.env.DATABASE_URL = "postgres://example/db";
    assert.equal(accountsEnabled(), true);
    delete process.env.DATABASE_URL;
    process.env.NEON_CONNECTION_STRING = "postgres://example/db";
    assert.equal(accountsEnabled(), true);
  } finally {
    delete process.env.DATABASE_URL;
    delete process.env.NEON_CONNECTION_STRING;
  }
  assert.equal(accountsEnabled(), false);
});

test("vault field validation mirrors paste-token rules", () => {
  assert.deepEqual(
    validateVaultFields("vercel", { vercel: " tok123 " }).fields,
    { vercel: "tok123" },
  );
  assert.deepEqual(
    validateVaultFields("supabase", {
      supabaseUrl: "https://x.supabase.co",
      supabaseKey: "k",
      bogusField: "dropped",
    }).fields,
    { supabaseUrl: "https://x.supabase.co", supabaseKey: "k" },
  );
  // GitHub is login identity, never a vault connector.
  assert.ok(validateVaultFields("github", { vercel: "x" }).error);
  assert.ok(!VAULT_CONNECTORS.has("github"));
  // Neon can be vaulted; auto-approve can never be stored for it.
  assert.ok(VAULT_CONNECTORS.has("neon"));
  assert.ok(!AUTOAPPROVE_CONNECTORS.has("neon"));
  // Empty / whitespace-bearing / oversized values are rejected.
  assert.ok(validateVaultFields("vercel", {}).error);
  assert.ok(validateVaultFields("vercel", { vercel: "has space" }).error);
  assert.ok(
    validateVaultFields("vercel", { vercel: "x".repeat(1025) }).error,
  );
  assert.ok(validateVaultFields("vercel", null).error);
});

test("session tokens are stored only as SHA-256 hashes", () => {
  const a = hashSessionToken("raw-token-a");
  assert.equal(a, hashSessionToken("raw-token-a"));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, hashSessionToken("raw-token-b"));
});

test("OAuth state carries its purpose and rejects tampering", () => {
  const sid = "0123456789abcdef0123456789abcdef";
  const login = createOAuthState(sid, "login");
  assert.equal(readOAuthState(login, sid)?.purpose, "login");
  assert.equal(verifyOAuthState(login, sid), true);
  const connect = createOAuthState(sid);
  assert.equal(readOAuthState(connect, sid)?.purpose, "connect");
  // Wrong session and tampered signature both fail closed.
  assert.equal(readOAuthState(login, "ffffffffffffffffffffffffffffffff"), null);
  const tampered = login.slice(0, -2) + (login.endsWith("aa") ? "bb" : "aa");
  assert.equal(readOAuthState(tampered, sid), null);
});

test("Phase 2 wiring: panel account box, vault saves, context enrichment", () => {
  const js = fs.readFileSync("public/nexus.js", "utf8");
  const css = fs.readFileSync("public/nexus.css", "utf8");
  assert.match(js, /\/api\/auth\/me/);
  assert.match(js, /Sign in with GitHub/);
  assert.match(js, /\/api\/auth\/github\/connect/);
  assert.match(js, /\/api\/auth\/tokens/);
  assert.match(js, /\/api\/auth\/autoapprove/);
  assert.match(js, /__nexusServerAutoApprove/);
  assert.match(css, /\.nexus-account \{/);
  for (const route of [
    "src/pages/api/connectors/status.js",
    "src/pages/api/connectors/approve.js",
    "src/pages/api/guest/chat.js",
    "src/pages/api/session.js",
  ])
    assert.match(
      fs.readFileSync(route, "utf8"),
      /enrichContextWithVault/,
      route,
    );
  const callback = fs.readFileSync(
    "src/pages/api/connectors/github/callback.js",
    "utf8",
  );
  assert.match(callback, /purpose === "login"/);
  assert.match(callback, /createDbSession/);
});
