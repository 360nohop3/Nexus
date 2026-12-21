import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename } from "node:path";
await mkdir("vendor/py", { recursive: true });
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const rows = (await readFile("vendor/wheels.sha256", "utf8"))
  .trim()
  .split("\n");
async function setup(row) {
  const [hash, path] = row.split(/\s+/);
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
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.ok || digest(bytes) !== hash)
      throw Error(`HTTP ${response.status}; SHA-256 mismatch or incomplete download`);
    await writeFile(path, bytes);
  } catch (error) {
    throw Error(
      `Python setup failed for ${file}: ${error.message}. Check network access to PyPI and the Pyodide wheel CDN, then rerun npm run setup:python.`,
      { cause: error },
    );
  }
}
await Promise.all(rows.map(setup));
console.log(rows.length, "pinned Python wheels verified");
