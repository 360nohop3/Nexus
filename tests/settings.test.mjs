import test from "node:test";
import assert from "node:assert/strict";
import { clientIP } from "../src/lib/http.mjs";
test("socket by default, only explicit proxies trusted", () => {
  const req = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: {
      "x-forwarded-for": "1.2.3.4, 5.6.7.8",
      "x-vercel-forwarded-for": "::1",
    },
  };
  delete process.env.VERCEL;
  delete process.env.NEXUS_TRUST_PROXY;
  assert.equal(clientIP(req), "127.0.0.1");
  process.env.NEXUS_TRUST_PROXY = "1";
  // The trusted proxy appends the address it saw, so only the rightmost entry
  // is its evidence; everything left of it came from the caller and can be
  // forged. This assertion used to expect the first value — the bug.
  assert.equal(clientIP(req), "5.6.7.8");
  req.headers["x-forwarded-for"] = "9.9.9.9, 5.6.7.8";
  assert.equal(clientIP(req), "5.6.7.8", "a spoofed left entry changes nothing");
  process.env.VERCEL = "1";
  assert.equal(clientIP(req), "::1");
  delete req.headers["x-vercel-forwarded-for"];
  assert.equal(clientIP(req), "127.0.0.1");
});
import { shellReady, processor } from "../src/lib/shell.mjs";
import { convert } from "../src/lib/convert.mjs";
test("shell and processor flags", async () => {
  assert(shellReady());
  assert(!shellReady("missing"));
  delete process.env.NEXUS_PROCESSOR;
  assert(processor());
  process.env.NEXUS_PROCESSOR = "0";
  assert(!processor());
  await assert.rejects(convert("unknown", Buffer.alloc(0)), /PyMuPDF.*Plotly/);
});
