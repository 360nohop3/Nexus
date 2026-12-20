import { python } from "../src/lib/python.mjs";
import test from "node:test";
import assert from "node:assert/strict";
test("sandbox isolation, files and cleanup", async () => {
  let killed = false,
    artifact;
  const provider = {
    create: async (opts) => {
      assert.equal(opts.allowInternetAccess, false);
      assert.ok(opts.timeoutMs <= 40000);
      return {
        kill: async () => (killed = true),
        runCode: async () => ({ logs: { stdout: ["3"], stderr: [] } }),
        files: {
          list: async () => [{ name: "data.csv", size: 1, type: "file" }],
          read: async () => Buffer.from("1"),
        },
      };
    },
  };
  const out = await python(
    { code: "print(3)" },
    (e) => (artifact = e.artifact),
    provider,
  );
  assert.equal(out.stdout, "3");
  assert.equal(artifact.name, "data.csv");
  assert.ok(killed);
});
