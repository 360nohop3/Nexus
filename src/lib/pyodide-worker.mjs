import { parentPort, workerData } from "node:worker_threads";
import { loadPyodide } from "pyodide";

let output = "";
const emitLine = (value) => {
  output += String(value) + "\n";
  if (output.length > 20_000) output = output.slice(-20_000);
};

try {
  const memory = new WebAssembly.Memory({ initial: 1024, maximum: 4096 });
  const py = await loadPyodide({ wasmMemory: memory, stdout: emitLine, stderr: (line) => emitLine(`stderr: ${line}`) });
  py.FS.mkdirTree("/home/pyodide/out");
  py.FS.chdir("/home/pyodide");
  py.globals.set("nexus_input", String(workerData.input || ""));
  // Pyodide's JS bridge is only used during bootstrap to close host capabilities.
  await py.runPythonAsync(`
import builtins, sys, js
for _name in ('process', 'require', 'fetch', 'XMLHttpRequest', 'WebSocket', 'Buffer'):
    try:
        setattr(js.globalThis, _name, js.undefined)
    except Exception:
        pass
sys.modules.pop('js', None)
_original_import = builtins.__import__
def _isolated_import(name, *args, **kwargs):
    if name == 'js' or name == 'pyodide' or name.startswith('pyodide.'):
        raise ImportError('JavaScript and Pyodide runtime access are disabled')
    return _original_import(name, *args, **kwargs)
builtins.__import__ = _isolated_import
`);
  const prelude = workerData.input ? "input_text = nexus_input\n" : "input_text = ''\n";
  const result = await py.runPythonAsync(`${prelude}${workerData.code}`, { filename: "nexus_user_code.py" });
  if (result !== undefined && result !== null) {
    try { emitLine(String(result)); } finally { result.destroy?.(); }
  }
  const files = [];
  let bytesTotal = 0;
  for (const name of py.FS.readdir("out")) {
    if (name === "." || name === ".." || !/^[a-zA-Z0-9 _.-]{1,100}\.(png|csv|xlsx|pdf|txt|md|json|zip)$/i.test(name)) continue;
    const raw = py.FS.readFile(`out/${name}`);
    if (files.length >= 5 || bytesTotal + raw.length > 2_000_000) break;
    bytesTotal += raw.length;
    files.push({ name, bytes: raw });
  }
  py.globals.destroy();
  parentPort.postMessage({ ok: true, stdout: output.slice(0, 7000), files });
} catch (error) {
  parentPort.postMessage({ ok: false, error: String(error?.message || error).slice(0, 1200) });
}
