import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Readable } from "node:stream";
import upload from "../src/pages/api/guest/upload.js";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "../src/lib/files.mjs";

// The route advertised 5 MB while Vercel refuses request bodies over about
// 4.5 MB, so the biggest "allowed" uploads died at the platform with no useful
// message. The ceiling is now below the platform's, on both sides.
delete process.env.NEXUS_ACCESS_KEY;
delete process.env.NEXUS_PUBLIC;
delete process.env.NEXUS_REQUIRE_ACCESS_KEY;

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
      return res;
    },
    end() {
      return res;
    },
  };
  return res;
};

test("the upload ceiling sits under Vercel's 4.5 MB body limit", () => {
  assert.equal(MAX_UPLOAD_BYTES, 4_400_000);
  assert.ok(MAX_UPLOAD_BYTES < 4.5 * 1000 * 1000);
  assert.equal(MAX_UPLOAD_LABEL, "4.4 MB");
});

test("a body over the ceiling is refused with the reason and a way forward", async () => {
  const body = Readable.from([Buffer.alloc(4_500_000, 1)]);
  body.headers = {};
  Object.assign(body, {
    method: "POST",
    headers: {
      "x-nexus": "1",
      "content-type": "application/octet-stream",
      "x-name": "big.pdf",
      "content-length": "4500000",
    },
    socket: { remoteAddress: "198.51.100.1" },
    query: {},
  });
  const res = response();
  await upload(body, res);
  assert.equal(res.statusCode, 413);
  assert.match(res.body.error, /4\.4 MB/);
  assert.match(res.body.error, /4\.5 MB/);
  // it points at the local path that really does take 50 MB files
  assert.match(res.body.error, /50 MB/);
});

test("the shell refuses the same size before sending it", () => {
  const page = fs.readFileSync("public/liquid-glass.html", "utf8");
  assert.match(page, /f\.size>4400000/);
  assert.doesNotMatch(page, /f\.size>5\*1024\*1024/);
  const nexus = fs.readFileSync("public/nexus.js", "utf8");
  assert.match(nexus, /f\.size > 4400000/);
  assert.doesNotMatch(nexus, /f\.size > 5000000/);
  assert.doesNotMatch(nexus, /Files up to 5 MB/);
});
