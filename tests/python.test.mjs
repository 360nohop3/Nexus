import { artifactTools, previousFiles } from "../src/lib/artifacts.mjs";
import { unzipSync } from "fflate";
import { pythonMode } from "../src/lib/packages.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { runPyodide, pythonTool, pythonToolWithArchive } from "../src/lib/python.mjs";

test("Pyodide worker runs standard Python and caps captured output", async () => {
  const result = await runPyodide({
    code: "print(1 + 2)\nprint(input_text)",
    input: "safe input",
  });
  assert.match(result.stdout, /3/);
  assert.match(result.stdout, /safe input/);
  assert.equal(result.memoryLimitMB, 384);
});

test("Pyodide can inspect attached ZIP text through a read-only mount", async () => {
  const result = await runPyodide(
    {
      code: `from pathlib import Path
p = Path('/home/pyodide/archive/src/readme.txt')
print(p.read_text())
print(Path('/home/pyodide/archive_manifest.json').read_text())
try:
 p.write_text('changed')
 print('write unexpectedly succeeded')
except OSError:
 print('read-only')`,
      archiveFiles: [{ name: "src/readme.txt", content: "archive content" }],
    },
    { stdlib: true },
  );
  assert.match(result.stdout, /archive content/);
  assert.match(result.stdout, /src\/readme.txt/);
  assert.match(result.stdout, /read-only/);
  assert.throws(
    () => runPyodide({ code: "print('x')", archiveFiles: [{ name: "../escape.txt", content: "bad" }] }),
    /invalid or unsafe path/,
  );
});

test("Pyodide worker does not inherit server environment secrets", async (t) => {
  process.env.NEXUS_TEST_SECRET = "must-not-leak";
  t.after(() => {
    delete process.env.NEXUS_TEST_SECRET;
  });
  const result = await runPyodide({
    code: "import os\nprint(os.getenv('NEXUS_TEST_SECRET'))",
  });
  assert.match(result.stdout, /None/);
});

test("Pyodide worker denies JavaScript bridge imports", async () => {
  await assert.rejects(
    runPyodide({ code: "import js" }),
    /JavaScript and Pyodide runtime access are disabled/,
  );
});

test("Pyodide worker terminates long-running code", async () => {
  await assert.rejects(
    runPyodide({ code: "while True: pass" }, { timeoutMs: 1000 }),
    /exceeded/,
  );
});

test("run_code tool schema requires Python and bounded code", () => {
  assert.equal(pythonTool.spec.function.name, "run_code");
  assert.equal(
    pythonTool.validate({ language: "python", code: "print(3)" }),
    true,
  );
  assert.equal(
    pythonTool.validate({ language: "javascript", code: "console.log(3)" }),
    false,
  );
});
test(
  "offline dataframe and plot emit valid PNG",
  { skip: pythonMode !== "full" },
  async () => {
    const events = [];
    await runPyodide(
      {
        code: `import numpy, pandas, openpyxl, matplotlib.pyplot as plt
plt.plot(pandas.Series(numpy.arange(4)**2))
plt.savefig('/home/pyodide/out/square.png')
pandas.Series(numpy.arange(4)**2).to_csv('out/data.csv')`,
      },
      { emit: (x) => events.push(x) },
    );
    const outputs = events.map((e) => e.artifact);
    const args = { files: outputs.map(({ name }) => ({ name, source: name })) };
    assert.equal(outputs.length, 2);
    const zipTool = artifactTools[2];
    assert(zipTool.validate(args));
    let zipped;
    zipTool.run(
      args,
      (e) => (zipped = unzipSync(Buffer.from(e.artifact.data, "base64"))),
      previousFiles(outputs),
    );
    for (const f of outputs)
      assert.equal(Buffer.from(zipped[f.name]).toString("base64"), f.data);
    assert.equal(
      Buffer.from(outputs.find((f) => f.name === "square.png").data, "base64")
        .subarray(1, 4)
        .toString(),
      "PNG",
    );
  },
);
test("restricted imports, host proc and oversized allocation fail", async () => {
  const result = await runPyodide({
    code: `for name in ['pyodide_js','_pyodide','ctypes']:
 try: __import__(name); raise AssertionError(name)
 except ImportError: pass
try: open('/proc/self/environ'); raise AssertionError('host proc')
except OSError: pass
try: bytearray(350*1024*1024); raise AssertionError('allocation')
except MemoryError: print('bounded')`,
  });
  assert.match(result.stdout, /bounded/);
});

test("stdlib fallback stays usable", async () => {
  const r = await runPyodide(
    { code: "import math; print(math.sqrt(25))" },
    { stdlib: true },
  );
  assert.match(r.stdout, /setup:python[\s\S]*5.0/);
});
test("bootstrap state is not shared with user globals", async () => {
  const r = await runPyodide(
    {
      code: `import sys, builtins, importlib, os
assert 'pyodide_js' not in sys.modules
assert '_original_import' not in globals() and '__loader__' not in globals()
try: importlib.import_module('js'); raise AssertionError()
except ImportError: pass
try: builtins.__import__=None; raise AssertionError()
except PermissionError: pass
assert not {'etc','root','workspace'}.intersection(os.listdir('/'))
print('isolated')`,
    },
    { stdlib: true },
  );
  assert.match(r.stdout, /isolated/);
});
