import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { basename } from "node:path";
export const notice =
  "Python standard library only: packages unavailable, run npm run setup:python and restart the app.";
export function parsePins(text) {
  const rows = text.trim().split(/\r?\n/);
  const seen = new Set();
  if (rows.length !== 15) throw Error("Expected 15 pinned Python wheels");
  return rows.map((row, index) => {
    const match = /^([a-f0-9]{64})\s+(vendor\/py\/[\w.-]+\.whl)$/.exec(row);
    if (!match || seen.has(match[2])) throw Error(`Invalid or duplicate wheel pin at line ${index+1}`);
    seen.add(match[2]);
    return match.slice(1);
  });
}
export function verifiedWheels() {
  try {
    return parsePins(readFileSync("vendor/wheels.sha256", "utf8")).map(([hash, path]) => {
      if (
        !/^vendor\/py\/[\w.-]+\.whl$/.test(path) ||
        createHash("sha256").update(readFileSync(path)).digest("hex") !== hash
      )
        throw Error();
      return basename(path);
    });
  } catch {
    return [];
  }
}
export function runtimeMode(exists = existsSync, wheels = verifiedWheels) {
  const files = ["pyodide.mjs", "pyodide.asm.wasm", "pyodide.asm.mjs", "python_stdlib.zip", "pyodide-lock.json"];
  if (!files.every(name => exists(`node_modules/pyodide/${name}`)) ||
      !["host", "worker"].every(name => exists(`src/lib/pyodide-${name}.mjs`))) return "unavailable";
  return wheels().length === 15 ? "full" : "stdlib";
}
export const pythonMode = runtimeMode();
