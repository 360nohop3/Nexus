import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename } from "node:path";
await mkdir("vendor/py", { recursive: true });
const digest = (b) => createHash("sha256").update(b).digest("hex");
const rows = (await readFile("vendor/wheels.sha256", "utf8"))
  .trim()
  .split("\n");
await Promise.all(
  rows.map(async (row) => {
    const [hash, path] = row.split(/\s+/),
      file = basename(path);
    if (!/^vendor\/py\/[\w.-]+\.whl$/.test(path)) throw Error("Invalid path");
    if (digest(await readFile(path).catch(() => "")) === hash) return;
    const [pkg, version] = file.split("-");
    const url = /^(openpyxl|et_xmlfile)$/.test(pkg)
      ? (
          await (
            await fetch(`https://pypi.org/pypi/${pkg}/${version}/json`)
          ).json()
        ).urls.find((x) => x.filename === file).url
      : `https://cdn.jsdelivr.net/pyodide/v314.0.8/full/${file}`;
    const res = await fetch(url),
      bytes = Buffer.from(await res.arrayBuffer());
    if (!res.ok || digest(bytes) !== hash)
      throw Error(`Invalid download: ${file} (${res.status})`);
    await writeFile(path, bytes);
  }),
);
console.log(rows.length, "wheels verified");
