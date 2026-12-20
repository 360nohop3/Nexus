import Zip from "adm-zip";
import { execFileSync as exec } from "node:child_process";
import { readFileSync as read, writeFileSync as write } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const manifest = "docs/DELIVERY_MANIFEST.txt";
const files = exec("git", ["ls-files", "-z"])
  .toString()
  .split("\0")
  .filter((n) => n && n !== manifest);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const binary = (n) => /\.(woff2?|ttf|whl|wasm|jpg)$/.test(n);
assert.equal(files.filter(binary).length, 87);
assert(files.includes("package-lock.json"));
write(
  manifest,
  files
    .map((n) => {
      const b = read(n);
      return `${sha(b)}  ${b.length}  ${n}\n`;
    })
    .join(""),
);
for (const [name, list] of [
  ["nexus-app.zip", [...files.filter((n) => !binary(n)), manifest]],
  ["nexus-binaries.zip", files.filter(binary)],
]) {
  const z = new Zip();
  for (const n of list) z.addFile(n, read(n));
  z.writeZip(name);
  const actual = exec("unzip", ["-l", name])
    .toString()
    .split("\n")
    .slice(3, -3)
    .map((l) => l.trim().split(/\s+/).slice(3).join(" "));
  assert.deepEqual(actual.sort(), list.sort());
  const check = new Zip(name);
  for (const n of list) assert.equal(sha(check.readFile(n)), sha(read(n)));
  console.log(name, list.length, "verified");
}
