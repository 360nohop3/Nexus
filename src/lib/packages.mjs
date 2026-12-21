import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { basename } from "node:path";
export const notice =
  "Python standard library only: packages unavailable, run npm run setup:python.";
export function verifiedWheels() {
  try {
    const rows = readFileSync("vendor/wheels.sha256", "utf8")
      .trim()
      .split("\n");
    if (rows.length !== 15) return [];
    return rows.map((row) => {
      const [hash, path] = row.split(/\s+/);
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
export const pythonMode = !existsSync("node_modules/pyodide/pyodide.asm.wasm")
  ? "unavailable"
  : verifiedWheels().length
    ? "full"
    : "stdlib";
