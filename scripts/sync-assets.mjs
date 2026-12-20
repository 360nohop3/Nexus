import { existsSync, copyFileSync, readFileSync } from "node:fs";
const source = ["sw.js", "assets/index-BNwWW2Gw.css"]
  .map((p) => readFileSync("public/" + p, "utf8"))
  .join("\n");
const fonts = new Set(source.match(/(?:geist|KaTeX)[\w-]+\.(?:woff2?|ttf)/g));
function copy(from, to) {
  if (!existsSync(to)) copyFileSync("node_modules/" + from, to);
}
for (const font of fonts) {
  const base = font.replace(/-[\w-]{8}\./, ".");
  const folder = base.startsWith("KaTeX")
    ? "katex/dist/fonts"
    : `@fontsource-variable/${base.startsWith("geist-mono") ? "geist-mono" : "geist"}/files`;
  copy(folder + "/" + base, "public/assets/" + font);
}
copy("sql.js/dist/sql-wasm.wasm", "public/sql-wasm.wasm");
if (!existsSync("public/nexus-wave.jpg")) {
  const { default: sharp } = await import("sharp");
  const paths = Array.from({ length: 115 }, (_, i) => {
    const t = i / 114;
    const points = Array.from({ length: 321 }, (_, j) => {
      const x = j / 320;
      const y =
        235 +
        Math.sin(x * 8.7 + t * 2.8 - 1) * 81 +
        Math.cos(x * 15 - t * 2.6) * 38 +
        (t - 0.5) * 100;
      return `${j * 4},${y.toFixed(2)}`;
    });
    return `<polyline fill="none" stroke="url(#g)" stroke-width="${i % 7 === 0 ? 1.65 : 0.9}" opacity="${0.32 + 0.55 * t}" points="${points.join(" ")}"/>`;
  }).join("");
  const svg = Buffer.from(
    `<svg width="1280" height="440" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop stop-color="#000"/><stop offset=".18" stop-color="#246a65"/><stop offset=".42" stop-color="#96ffdd"/><stop offset=".66" stop-color="#48ddbf"/><stop offset=".86" stop-color="#328699"/><stop offset="1" stop-color="#000"/></linearGradient></defs><rect width="100%" height="100%" fill="black"/>${paths}</svg>`,
  );
  const glow = await sharp(svg).blur(18).png().toBuffer();
  await sharp(svg)
    .composite([{ input: glow, blend: "screen" }])
    .jpeg({ quality: 94 })
    .toFile("public/nexus-wave.jpg");
}
console.log(fonts.size, "fonts, wasm and wave ready");
