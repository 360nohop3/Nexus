import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// F3: one envelope, one request id. A failure has to be answerable — the same
// id goes on the response header, in the body, and into the log line.

const { withErrors, fail, envelope, requestIdFor, codeFor } = await import("../src/lib/errors.mjs");
const { limited, invalid, reject } = await import("../src/lib/http.mjs");

const fakeRes = () => {
  const headers = {};
  const res = {
    headersSent: false,
    writableEnded: false,
    statusCode: 0,
    body: null,
    ended: false,
    setHeader(name, value) { headers[String(name).toLowerCase()] = value; },
    getHeader(name) { return headers[String(name).toLowerCase()]; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; this.writableEnded = true; return this; },
    end() { this.ended = true; this.writableEnded = true; },
  };
  return res;
};
const fakeReq = (headers = {}) => ({ headers, method: "POST", socket: { remoteAddress: "127.0.0.1" } });
const quiet = async (fn) => {
  const original = console.error;
  const seen = [];
  console.error = (...args) => seen.push(args.join(" "));
  try {
    const result = await fn();
    return { result, seen };
  } finally {
    console.error = original;
  }
};

test("a success passes through and still carries a request id", async () => {
  const req = fakeReq();
  const res = fakeRes();
  const handler = withErrors(async (rq, rs) => { rs.status(200).json({ ok: true }); return "done"; });
  assert.equal(await handler(req, res), "done");
  assert.equal(res.statusCode, 200);
  assert.match(res.getHeader("x-request-id"), /^[0-9a-f-]{36}$/);
  assert.equal(res.getHeader("cache-control"), "no-store");
});

test("a safe error keeps its status and wording, in the envelope", async () => {
  const req = fakeReq();
  const res = fakeRes();
  await withErrors(async () => { reject(413, "Body too large."); })(req, res);
  assert.equal(res.statusCode, 413);
  assert.equal(res.body.error, "Body too large.");
  assert.equal(res.body.code, "too_large");
  assert.equal(res.body.requestId, res.getHeader("x-request-id"));
  assert.equal(res.body.stack, undefined);
});

test("an unexpected throw is a plain sentence, logged under the same id", async () => {
  const req = fakeReq();
  const res = fakeRes();
  const { seen } = await quiet(() => withErrors(async () => {
    throw new TypeError("upstream socket exploded at 10.2.3.4");
  })(req, res));
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, "Something went wrong on our side.");
  assert.equal(res.body.code, "server_error");
  assert.equal(res.body.requestId, res.getHeader("x-request-id"));
  assert.ok(!JSON.stringify(res.body).includes("exploded"), "the internal message must not reach the client");
  assert.equal(seen.length, 1);
  assert.ok(seen[0].includes(res.body.requestId), "the log line names the id the client was given");
  assert.ok(seen[0].includes("exploded"), "the log keeps the real reason");
});

test("a client-supplied id is echoed only when it is a sane token", async () => {
  const ok = fakeRes();
  await withErrors(async () => {})(fakeReq({ "x-request-id": "abc12345-ok" }), ok);
  assert.equal(ok.getHeader("x-request-id"), "abc12345-ok");

  const junk = fakeRes();
  await withErrors(async () => {})(fakeReq({ "x-request-id": "<script>alert(1)</script>" }), junk);
  assert.match(junk.getHeader("x-request-id"), /^[0-9a-f-]{36}$/);
});

test("a response that already started is ended, not overwritten", async () => {
  const req = fakeReq();
  const res = fakeRes();
  res.headersSent = true;
  const { seen } = await quiet(() => withErrors(async () => { throw new Error("mid-stream"); })(req, res));
  assert.equal(res.body, null, "no JSON on top of a stream");
  assert.ok(res.ended, "the stream is closed");
  assert.equal(seen.length, 1);
});

test("rate limits and bad origins use the same envelope", async () => {
  const req = fakeReq();
  const res = fakeRes();
  let limitedHit = false;
  for (let i = 0; i < 40 && !limitedHit; i += 1) limitedHit = await limited(req, res, "chat");
  assert.ok(limitedHit, "the limit is reachable");
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.code, "rate_limited");
  assert.ok(res.body.requestId);
  assert.ok(res.body.hint.includes("Try again"));
  assert.ok(Number(res.getHeader("retry-after")) > 0);

  const bad = fakeRes();
  assert.equal(invalid(fakeReq({}), bad), true);
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.body.code, "bad_request");
  assert.ok(bad.body.requestId);
});

test("fail() answers 5xx with a log line and 4xx without one", async () => {
  const req = fakeReq();
  const four = fakeRes();
  const fourQuiet = await quiet(() => fail(req, four, 404, "Run not found"));
  assert.equal(four.statusCode, 404);
  assert.equal(fourQuiet.seen.length, 0, "a 404 is not an incident");

  const five = fakeRes();
  const fiveLogged = await quiet(() => fail(req, five, 503, "Media provider unavailable."));
  assert.equal(five.statusCode, 503);
  assert.equal(five.body.code, "unavailable");
  assert.equal(fiveLogged.seen.length, 1);
});

test("envelope() never invents a field it was not given", () => {
  assert.deepEqual(Object.keys(envelope(400, "Nope")), ["error", "code"]);
  assert.equal(codeFor(418), "error");
});

test("every API route is behind the wrapper", () => {
  const root = "src/pages/api";
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".js")) files.push(full);
    }
  };
  walk(root);
  assert.ok(files.length >= 22, `only ${files.length} routes found`);
  const unwrapped = files.filter((file) => {
    const text = fs.readFileSync(file, "utf8");
    return text.includes("export default") && !text.includes("withErrors");
  });
  assert.deepEqual(unwrapped, [], "routes that bypass the error envelope");
});

test("the shell shows the short id so it can be quoted", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  assert.match(html, /function pgErrText\(d, fallback\)\{/);
  assert.match(html, /return ref\?`\$\{base\} \(ref \$\{ref\}\)`:base;/);
  assert.ok(html.includes("pgErrText(d,'Chat unavailable (HTTP '+r.status+').')"));
  assert.ok(html.includes("pgErrText(d,'Upload failed (HTTP '+r.status+').')"));
});

test("the limiter is shared when a database exists, and honest when it does not", async () => {
  const http = fs.readFileSync("src/lib/http.mjs", "utf8");
  const db = fs.readFileSync("src/lib/db.mjs", "utf8");
  // one counter, one window, one place that decides the ceiling
  assert.match(http, /const LIMIT_WINDOW_MS = 60000;/);
  assert.match(http, /const limitFor = \(scope\) => \(scope === "media" \? 120 : 30\);/);
  assert.match(http, /async function sharedCount\(id, windowMs\) \{/);
  assert.match(http, /INSERT INTO nexus_rate_limits \(bucket, count, reset_at\)/);
  assert.match(http, /ON CONFLICT \(bucket\) DO UPDATE SET/);
  assert.match(http, /A limiter that throws must never take the route down/);
  assert.match(db, /CREATE TABLE IF NOT EXISTS nexus_rate_limits \(/);
  assert.match(db, /bucket text PRIMARY KEY/);
});

test("an unreachable database degrades to the in-memory window instead of failing", async () => {
  const saved = process.env.DATABASE_URL;
  // port 1 refuses instantly, so this exercises the fallback, not a timeout
  process.env.DATABASE_URL = "postgres://nexus:nexus@127.0.0.1:1/nexus?connect_timeout=2";
  try {
    const req = { headers: {}, socket: { remoteAddress: "198.51.100.77" } };
    let last = false;
    for (let i = 0; i < 31 && !last; i += 1) last = await limited(req, fakeRes(), "chat");
    assert.equal(last, true, "the limit still applies when the counter store is down");
    const res = fakeRes();
    for (let i = 0; i < 31; i += 1) await limited(req, res, "core");
    assert.equal(res.statusCode, 429);
    assert.equal(res.body.code, "rate_limited");
    assert.ok(Number(res.getHeader("retry-after")) >= 1);
  } finally {
    if (saved == null) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  }
});
