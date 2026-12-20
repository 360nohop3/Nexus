import { existsSync, readFileSync } from "node:fs";
import { shellReady } from "../src/lib/shell.mjs";
const names = readFileSync("public/assets/index-BNwWW2Gw.css", "utf8").match(
  /(?:geist|KaTeX)[\w-]+\.(?:woff2?|ttf)/g,
);
if (!shellReady() || names.some((name) => !existsSync("public/assets/" + name)))
  await import("./sync-assets.mjs");
