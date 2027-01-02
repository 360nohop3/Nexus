import test from "node:test";
import assert from "node:assert/strict";
import { allowed, resetAccessFailures } from "../src/lib/access.mjs";

// A wrong password used to cost nothing, so the single shared secret could be
// guessed forever. Ten failures inside a minute from one address now hold that
// address back, and the hold expires on its own.
const key = "correct-horse";
const response = () => {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  return res;
};
const request = (password, ip = "203.0.113.7") => ({
  headers: {
    ...(password
      ? { authorization: "Basic " + Buffer.from("nexus:" + password).toString("base64") }
      : {}),
    "x-forwarded-for": ip,
  },
  socket: { remoteAddress: ip },
});

const saved = {};
for (const name of ["NEXUS_ACCESS_KEY", "NEXUS_PUBLIC", "NEXUS_TRUST_PROXY", "VERCEL", "NEXUS_REQUIRE_ACCESS_KEY"])
  saved[name] = process.env[name];

test("failed logins are rate limited before the 401", () => {
  resetAccessFailures();
  delete process.env.NEXUS_PUBLIC;
  delete process.env.VERCEL;
  delete process.env.NEXUS_TRUST_PROXY;
  process.env.NEXUS_ACCESS_KEY = key;

  for (let i = 1; i <= 10; i += 1) {
    const res = response();
    assert.equal(allowed(request("wrong"), res), false, `attempt ${i}`);
    assert.equal(res.statusCode, 401, `attempt ${i} is a plain denial`);
    assert.equal(res.headers["www-authenticate"], 'Basic realm="NEXUS"');
  }

  const locked = response();
  assert.equal(allowed(request("wrong"), locked), false);
  assert.equal(locked.statusCode, 429);
  assert.equal(locked.headers["retry-after"], "60");
  assert.match(locked.body.error, /Too many wrong passwords/);
  // The lockout is checked before the password is compared, so a guess cannot
  // be tested cheaply while the address is held — even a correct one waits.
  const good = response();
  assert.equal(allowed(request(key), good), false);
  assert.equal(good.statusCode, 429);
  assert.match(good.body.error, /Too many wrong passwords/);
  // and nothing about that attempt extended or cleared the window
  const stillLocked = response();
  assert.equal(allowed(request("wrong"), stillLocked), false);
  assert.equal(stillLocked.statusCode, 429);

  // A different client address is unaffected.
  const other = response();
  assert.equal(allowed(request(key, "198.51.100.9"), other), true);
});

test("a good password clears that address's window", () => {
  resetAccessFailures();
  process.env.NEXUS_ACCESS_KEY = key;
  for (let i = 0; i < 9; i += 1) allowed(request("wrong"), response());
  assert.equal(allowed(request(key), response()), true);
  // nine more failures would have tripped the limit; the counter restarted
  for (let i = 0; i < 9; i += 1) {
    const res = response();
    assert.equal(allowed(request("wrong"), res), false);
    assert.equal(res.statusCode, 401);
  }
  resetAccessFailures();
  for (const name of Object.keys(saved)) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});
