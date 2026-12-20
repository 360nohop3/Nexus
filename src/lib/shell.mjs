import { existsSync, readFileSync } from "node:fs";
export function shellReady(root = "public") {
  try {
    const assets = readFileSync(root + "/sw.js", "utf8")
      .split("self.addEventListener('activate'")[0]
      .matchAll(/["'](\/[^"']+)["']/g);
    const paths = Array.from(assets, (m) => m[1].split(/[?#]/)[0]);
    return paths.length > 0 && paths.every((p) => existsSync(root + p));
  } catch {
    return false;
  }
}
export const sw = shellReady();
export const processor = () => process.env.NEXUS_PROCESSOR !== "0";
