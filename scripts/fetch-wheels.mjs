import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { parsePins } from "../src/lib/packages.mjs";
import { createHash, randomUUID } from "node:crypto";
import { basename } from "node:path";
await mkdir("vendor/py", { recursive: true });
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const rows = parsePins(await readFile("vendor/wheels.sha256", "utf8"));
async function setup([hash, path]) {
  const file = basename(path);
  if (!/^vendor\/py\/[\w.-]+\.whl$/.test(path)) throw Error("Invalid pinned wheel path");
  if (digest(await readFile(path).catch(() => "")) === hash) return;
  try {
    const [pkg, version] = file.split("-");
    let url;
    if (/^(openpyxl|et_xmlfile)$/.test(pkg)) {
      const metadata = await fetch(`https://pypi.org/pypi/${pkg}/${version}/json`, {
        signal: AbortSignal.timeout(30000),
      });
      if (!metadata.ok)
        throw Error(`PyPI metadata returned HTTP ${metadata.status}`);
      const release = await metadata.json();
      url = release.urls.find((item) => item.filename === file)?.url;
      if (!url) throw Error(`Pinned wheel ${file} is not available on PyPI`);
    } else url = `https://cdn.jsdelivr.net/pyodide/v314.0.8/full/${file}`;
    if (new URL(url).protocol !== "https:") throw Error("Expected HTTPS wheel URL");
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.ok) throw Error(`Download returned HTTP ${response.status}`);
    if (!bytes.length || digest(bytes) !== hash)
      throw Error(`HTTP ${response.status}; SHA-256 mismatch or incomplete download`);
    const temp = `${path}.${randomUUID()}.part`;
    try {
      await writeFile(temp, bytes, { flag: "wx" });
      await rename(temp, path);
    } finally { await rm(temp, { force: true }); }
  } catch (error) {
    throw Error(
      `Python setup failed for ${file}: ${error.message}. Check network access to PyPI and the Pyodide wheel CDN, then rerun npm run setup:python.`,

    );
  }
}
const results = await Promise.allSettled(rows.map(setup));
for (const result of results) if (result.status === "rejected") throw result.reason;
console.log(rows.length, "pinned Python wheels verified");
