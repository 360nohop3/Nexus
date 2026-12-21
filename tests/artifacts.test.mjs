import test from "node:test";
import assert from "node:assert/strict";
import { artifactTools } from "../src/lib/artifacts.mjs";
test("empty file, safe path and replacement rules", () => {
  const [create, edit] = artifactTools;
  const args = { name: "a", content: "" };
  assert.ok(create.validate(args));
  assert.equal(create.run(args, () => {}).bytes, 0);
  assert.throws(() => create.run({ ...args, name: "../a" }, () => {}));
  const e = { ...args, content: "xx", find: "x", replace: "ab" };
  assert.throws(() => edit.run(e, () => {}), /more than once/);
  assert.equal(edit.run({ ...e, replace_all: true }, () => {}).bytes, 4);
});
