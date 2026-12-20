import test from "node:test";
import assert from "node:assert/strict";
import { runPyodide, pythonTool } from "../src/lib/python.mjs";

test("Pyodide worker runs standard Python and caps captured output", async () => {
  const result = await runPyodide({ code: "print(1 + 2)\nprint(input_text)", input: "safe input" });
  assert.match(result.stdout, /3/);
  assert.match(result.stdout, /safe input/);
  assert.equal(result.memoryLimitMB, 384);
});

test("Pyodide worker does not inherit server environment secrets", async (t) => {
  process.env.NEXUS_TEST_SECRET = "must-not-leak";
  t.after(() => { delete process.env.NEXUS_TEST_SECRET; });
  const result = await runPyodide({ code: "import os\nprint(os.getenv('NEXUS_TEST_SECRET'))" });
  assert.match(result.stdout, /None/);
});

test("Pyodide worker denies JavaScript bridge imports", async () => {
  await assert.rejects(runPyodide({ code: "import js" }), /JavaScript and Pyodide runtime access are disabled/);
});

test("Pyodide worker terminates long-running code", async () => {
  await assert.rejects(runPyodide({ code: "while True: pass" }, { timeoutMs: 1000 }), /exceeded/);
});

test("run_code tool schema requires Python and bounded code", () => {
  assert.equal(pythonTool.spec.function.name, "run_code");
  assert.equal(pythonTool.validate({ language: "python", code: "print(3)" }), true);
  assert.equal(pythonTool.validate({ language: "javascript", code: "console.log(3)" }), false);
});
