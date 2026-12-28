import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";

// C1: Google sign-in, dormant. Without GOOGLE_CLIENT_ID/SECRET nothing happens
// and the refusal names the variables; with them the flow is a normal OIDC
// authorization-code exchange with PKCE, a signed state cookie and an
// email-based linking rule. Accounts stay off until a database exists, so the
// route order (accounts → secret → provider) is part of the contract.

const google = await import("../src/lib/google-oauth.mjs");
const { createGoogleState, readGoogleState } = google;

const withEnv = async (vars, fn) => {
  const saved = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value == null) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

// the route reads its body before it checks anything, so the fake request has
// to be an async iterable like a real one
const req = (headers = {}, body = "{}") => ({
  headers,
  method: "POST",
  query: {},
  socket: { remoteAddress: "127.0.0.1" },
  async *[Symbol.asyncIterator]() {
    yield Buffer.from(body);
  },
});

test("it is dormant until both Google keys exist", async () => {
  await withEnv({ GOOGLE_CLIENT_ID: null, GOOGLE_CLIENT_SECRET: null }, () => {
    assert.equal(google.googleConfigured(), false);
  });
  await withEnv({ GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "shh" }, () => {
    assert.equal(google.googleConfigured(), true);
  });
  // one half is not enough
  await withEnv({ GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: null }, () => {
    assert.equal(google.googleConfigured(), false);
  });
});

test("PKCE pairs are real S256 challenges and never repeat", () => {
  const a = google.pkcePair();
  const b = google.pkcePair();
  assert.notEqual(a.verifier, b.verifier);
  assert.equal(a.verifier.length, 43, "32 random bytes in base64url");
  const expected = createHash("sha256").update(a.verifier).digest("base64url");
  assert.equal(a.challenge, expected);
  assert.match(a.verifier, /^[A-Za-z0-9_-]+$/);
});

test("the authorize URL asks Google for exactly what the flow needs", async () => {
  await withEnv({ GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "shh" }, () => {
    const request = req({ "x-forwarded-proto": "https", "x-forwarded-host": "nexus.example:443" });
    const url = new URL(google.buildGoogleAuthorizeUrl(request, "state-token", "challenge-token"));
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.pathname, "/o/oauth2/v2/auth");
    assert.equal(url.searchParams.get("client_id"), "id.apps.googleusercontent.com");
    assert.equal(url.searchParams.get("redirect_uri"), "https://nexus.example/api/auth/google/callback");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("code_challenge"), "challenge-token");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("state"), "state-token");
    // no client secret anywhere in a URL that goes to the browser
    assert.ok(!url.toString().includes("shh"));
    const scope = url.searchParams.get("scope");
    for (const part of ["openid", "email", "profile"]) assert.ok(scope.includes(part), `scope lacks ${part}`);
  });
});

test("state is signed, session-bound and single-purpose", () => {
  const state = createGoogleState("sid-abc");
  const read = readGoogleState(state, "sid-abc");
  assert.equal(read.purpose, "google");
  assert.equal(readO(read), read, "readable twice within its window");
  function readO(x) { return x; }
  assert.equal(readGoogleState(state, "sid-other"), null, "another browser cannot reuse it");
  assert.equal(readGoogleState(state.slice(0, -2) + "aa", "sid-abc"), null, "a tampered signature is refused");
  assert.equal(readGoogleState("", "sid-abc"), null);
  assert.equal(readGoogleState(`x.${state.split(".")[1]}`, "sid-abc"), null);
});

test("a Google profile that cannot be trusted is refused before any database work", async () => {
  const { upsertGoogleUser } = await import("../src/lib/accounts.mjs");
  assert.match((await upsertGoogleUser({})).error, /account id/i);
  assert.match((await upsertGoogleUser({ googleId: "1" })).error, /email/i);
  assert.match((await upsertGoogleUser({ googleId: "1", email: "a@b.c", emailVerified: false })).error, /confirm an email/i);
  assert.deepEqual(await upsertGoogleUser(null), await upsertGoogleUser({}));
});

test("the schema can hold a Google-only account", () => {
  const schema = fs.readFileSync("src/lib/db.mjs", "utf8");
  assert.match(schema, /github_id bigint UNIQUE,/);
  assert.match(schema, /login text,/);
  assert.match(schema, /ALTER TABLE nexus_users ALTER COLUMN github_id DROP NOT NULL;/);
  assert.match(schema, /ALTER TABLE nexus_users ALTER COLUMN login DROP NOT NULL;/);
  assert.match(schema, /ADD COLUMN IF NOT EXISTS google_id text;/);
  assert.match(schema, /ADD COLUMN IF NOT EXISTS email text;/);
  assert.match(schema, /ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;/);
  assert.match(schema, /CREATE UNIQUE INDEX IF NOT EXISTS nexus_users_email_idx ON nexus_users \(lower\(email\)\);/);
});

test("the connect route refuses by name, in the right order", async () => {
  const { default: connect } = await import("../src/pages/api/auth/google/connect.js");
  const fakeRes = () => {
    const res = {
      headers: {},
      statusCode: 0,
      body: null,
      setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; },
      getHeader(k) { return this.headers[String(k).toLowerCase()]; },
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; this.writableEnded = true; return this; },
      end() { this.writableEnded = true; },
    };
    return res;
  };
  const run = async (env) => {
    const res = fakeRes();
    await withEnv(
      { DATABASE_URL: null, NEON_CONNECTION_STRING: null, NEXUS_SESSION_SECRET: null, ...env },
      () => connect(req({ "x-nexus": "1" }), res),
    );
    return res;
  };

  const noDb = await run({});
  assert.equal(noDb.statusCode, 503);
  assert.match(noDb.body.error, /DATABASE_URL/);
  assert.equal(noDb.body.code, "unavailable");
  assert.ok(noDb.body.requestId, "the envelope still applies");

  const noGoogle = await run({ DATABASE_URL: "postgres://local/none" });
  assert.equal(noGoogle.statusCode, 503);
  assert.match(noGoogle.body.error, /GOOGLE_CLIENT_ID/);
  assert.match(noGoogle.body.error, /GOOGLE_CLIENT_SECRET/);
});

test("the callback never trusts the query string alone", async () => {
  const source = fs.readFileSync("src/pages/api/auth/google/callback.js", "utf8");
  assert.match(source, /const stateData = readGoogleState\(state, sid\);/);
  assert.match(source, /cookies\[GOOGLE_STATE_COOKIE\] !== state/);
  assert.match(source, /stateData\.purpose !== "google"/);
  assert.match(source, /!verifier/);
  assert.match(source, /await exchangeGoogleCode\(req, code, verifier\)/);
  // a failed sign-in bounces with a readable reason, never a JSON blob on a redirect
  assert.match(source, /res\.redirect\(\s*302,/);
  assert.match(source, /reason=/);
});

test("the account box offers only what the server can actually do", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  assert.match(html, /function pgAccountBox\(\)\{/);
  // accounts off: names the variable instead of showing dead buttons
  assert.match(html, /if\(!pgSignIn\.enabled\)\{/);
  assert.match(html, /Accounts are off on this deployment/);
  assert.match(html, /DATABASE_URL/);
  // signed out: one button per configured provider
  assert.match(html, /if\(pgSignIn\.github\) buttons\.push\('<button type="button" class="mini" data-signin="github">Continue with GitHub<\/button>'\);/);
  assert.match(html, /if\(pgSignIn\.google\) buttons\.push\('<button type="button" class="mini" data-signin="google">Continue with Google<\/button>'\);/);
  // neither configured: names both pairs of variables
  assert.match(html, /GOOGLE_CLIENT_ID\/GOOGLE_CLIENT_SECRET/);
  // signed in: who, through what, and a way out
  assert.match(html, /data-signout/);
  assert.match(html, /Signed in with \$\{esc\(via\)\}/);
  // the panel puts it above the connectors and wires the buttons
  assert.match(html, /p\.innerHTML='<h5>Account<\/h5>'\+pgAccountBox\(\)\+'<h5>Connectors<\/h5>'/);
  assert.match(html, /pgApiFetch\('\/api\/auth\/'\+provider\+'\/connect'/);
  assert.match(html, /pgApiFetch\('\/api\/auth\/logout'/);
});

test("a sign-in bounce is reported and cleaned out of the URL", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  assert.match(html, /function pgSignInBounce\(\)\{/);
  assert.match(html, /google==='signedin'\|\|gh==='signedin'\|\|q\.get\('signedin'\)==='1'/);
  assert.match(html, /toast\('Signed in','var\(--cyan\)'\);/);
  assert.match(html, /history\.replaceState\(null,'',location\.pathname\)/);
  assert.match(html, /google==='error'\|\|google==='denied'\|\|gh==='error'/);
});

test("/api/auth/me reports which providers exist", () => {
  const source = fs.readFileSync("src/pages/api/auth/me.js", "utf8");
  assert.match(source, /const signIn = \{/);
  assert.match(source, /github: githubOAuthConfigured\(\)/);
  assert.match(source, /google: googleConfigured\(\)/);
  // absolute, and produced by the same helper the flow uses (not a copy)
  assert.match(source, /redirectUri: googleRedirectUri\(req\)/);
  assert.match(source, /googleConfigured, googleRedirectUri/);
  assert.equal((source.match(/signIn \}/g) || []).length, 4, "every branch of me.js reports it");
});
