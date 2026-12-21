import { verifiedWheels, notice } from "./packages.mjs";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { loadPyodide } from "pyodide";

let output = "";
const emitLine = (value) => {
  output += String(value) + "\n";
  if (output.length > 20_000) output = output.slice(-20_000);
};

try {
  const cache = resolve("vendor/py");
  const wheels = workerData.stdlib ? [] : verifiedWheels();
  if (!wheels.length) emitLine(notice);
  const py = await loadPyodide({
    packageCacheDir: cache,
    stdout: emitLine,
    stderr: (line) => emitLine(`stderr: ${line}`),
  });
  if (wheels.length)
    await py.loadPackage(["numpy", "pandas", "matplotlib"], {
      messageCallback: () => {},
    });
  for (const wheel of wheels.filter((n) => /^(openpyxl|et_xmlfile)-/.test(n)))
    py.unpackArchive(
      new Uint8Array(readFileSync(resolve(cache, wheel))),
      "zip",
      { extractDir: "/home/pyodide" },
    );
  py.FS.mkdirTree("/home/pyodide/out");
  const archiveFiles = Array.isArray(workerData.archiveFiles)
    ? workerData.archiveFiles
    : [];
  const archiveRoot = "/home/pyodide/archive";
  py.FS.mkdirTree(archiveRoot);
  const archiveDirectories = new Set([archiveRoot]);
  const archiveManifest = [];
  for (const entry of archiveFiles) {
    if (
      !entry || typeof entry.name !== "string" || typeof entry.content !== "string" ||
      !entry.name || entry.name.startsWith("/") || /^[a-z]:/i.test(entry.name) ||
      entry.name.split(/[\\/]/).some((part) => !part || part === "." || part === "..")
    ) throw Error("Invalid read-only archive mount path");
    const parts = entry.name.split("/");
    const filename = parts.pop();
    let directory = archiveRoot;
    for (const part of parts) {
      directory += `/${part}`;
      py.FS.mkdirTree(directory);
      archiveDirectories.add(directory);
    }
    const path = `${directory}/${filename}`;
    py.FS.writeFile(path, new TextEncoder().encode(entry.content));
    py.FS.chmod(path, 0o444);
    archiveManifest.push({ path: entry.name, bytes: new TextEncoder().encode(entry.content).length });
  }
  const manifestPath = "/home/pyodide/archive_manifest.json";
  py.FS.writeFile(manifestPath, new TextEncoder().encode(JSON.stringify(archiveManifest, null, 2)));
  py.FS.chmod(manifestPath, 0o444);
  for (const directory of archiveDirectories) py.FS.chmod(directory, 0o555);
  py.FS.chdir("/home/pyodide");
  py.globals.set("nexus_input", String(workerData.input || ""));
  // Pyodide's JS bridge is only used during bootstrap to close host capabilities.
  await py.runPythonAsync(`
import builtins, sys, js, os
os.environ['MPLBACKEND']='Agg'
sys.path.insert(0,'/home/pyodide')
${wheels.length ? "import numpy, pandas, openpyxl, matplotlib.pyplot" : ""}
for _name in ('process', 'require', 'fetch', 'XMLHttpRequest', 'WebSocket', 'Buffer'):
    try:
        setattr(js.globalThis, _name, js.undefined)
    except Exception:
        pass
import importlib, types
_blocked = {'js','pyodide','pyodide_js','_pyodide','_pyodide_core','ctypes'}
for _module in tuple(sys.modules):
    if _module.split('.')[0] in _blocked:
        sys.modules.pop(_module, None)
def _guard(original):
    def checked(name,*args,**kwargs):
        if name.split('.')[0] in _blocked:
            raise ImportError('JavaScript and Pyodide runtime access are disabled')
        return original(name,*args,**kwargs)
    return checked
builtins.__import__ = _guard(builtins.__import__)
importlib.import_module = _guard(importlib.import_module)
class _Locked(types.ModuleType):
    def __setattr__(self, name, value):
        if name == '__import__': raise PermissionError('Protected import hook')
        super().__setattr__(name,value)
builtins.__class__ = _Locked
_user = {'__name__':'__main__', '__builtins__': types.MappingProxyType(vars(builtins).copy()), 'input_text': nexus_input}
`);
  const globals = py.globals.get("_user");
  const result = await py.runPythonAsync(workerData.code, {
    globals,
    filename: "nexus_user_code.py",
  });
  globals.destroy();
  if (result !== undefined && result !== null) {
    try {
      emitLine(String(result));
    } finally {
      result.destroy?.();
    }
  }
  const files = [];
  let bytesTotal = 0;
  for (const name of py.FS.readdir("out")) {
    if (
      name === "." ||
      name === ".." ||
      !/^[a-zA-Z0-9 _.-]{1,100}\.(png|csv|xlsx|pdf|txt|md|json|zip)$/i.test(
        name,
      )
    )
      continue;
    const raw = py.FS.readFile(`out/${name}`);
    if (files.length >= 5 || bytesTotal + raw.length > 2_000_000) break;
    bytesTotal += raw.length;
    files.push({ name, bytes: raw });
  }
  py.globals.destroy();
  parentPort.postMessage({ ok: true, stdout: output.slice(0, 7000), files });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    error: String(error?.message || error).slice(0, 1200),
  });
}
