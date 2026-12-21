import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
test("all local shell references resolve", () => {
  for (const [file, pattern] of [
    ["workspace.html", /(?:href|src)="([^"]+)"/g],
    ["sw.js", /["'](\/[^"']+)["']/g],
    ["assets/index-BNwWW2Gw.css", /url\(["']?([^)'" ]+)/g],
  ]) {
    for (const [, url] of fs
      .readFileSync("public/" + file, "utf8")
      .split("self.addEventListener('activate'")[0]
      .matchAll(pattern)) {
      if (/^(data:|https?:|#)/.test(url)) continue;
      const local = path.resolve("/", path.dirname(file), url.split(/[?#]/)[0]);
      assert.ok(fs.existsSync("public" + local), local);
    }
  }
});
test("shell theme is white/blue + AMOLED black and loads after the bundle CSS", () => {
  const css = fs.readFileSync("public/nexus.css", "utf8");
  const shell = fs.readFileSync("public/workspace.html", "utf8");
  assert.ok(
    shell.indexOf("/assets/index-BNwWW2Gw.css") <
      shell.indexOf('href="/nexus.css"'),
    "nexus.css must load after the bundle stylesheet so theme overrides win",
  );
  assert.match(css, /\.app \{[^}]*--bg: #000000;/s);
  assert.match(css, /\.app \{[^}]*--accent: #2f6bff;/s);
  assert.match(css, /\.app\.light \{[^}]*--accent: #1f5cff;/s);
  assert.match(css, /\.app\.light \{[^}]*--bg: #f7f9fc;/s);
  assert.doesNotMatch(css, /92e6c8|98e9cd|85e7c4|81e6c4|106b54|8ee5c6/i);
  const icon = fs.readFileSync("public/icon.svg", "utf8");
  assert.match(icon, /#2f6bff/);
  assert.doesNotMatch(icon, /8ee5c6/i);
  assert.match(
    fs.readFileSync("public/manifest.webmanifest", "utf8"),
    /"background_color":"#000000"/,
  );
  assert.match(
    fs.readFileSync("public/sw.js", "utf8"),
    /nexus-shell-v14-liquid-glass-sdf/,
  );
});
test("redesign is structural: wider sidebar, flat header, editorial home, divided composer", () => {
  const css = fs.readFileSync("public/nexus.css", "utf8");
  // Sidebar geometry (collapsed offset must track the new width).
  assert.match(css, /\.app \.sidebar \{[^}]*width: 272px;/s);
  assert.match(css, /\.app\.collapsed \.sidebar \{[^}]*margin-left: -272px;/s);
  assert.match(css, /\.app \.recent\.selected \{[^}]*box-shadow: inset 2px 0 0 var\(--accent\)/s);
  // Flat top bar.
  assert.match(css, /\.app header \{[^}]*border-bottom: 1px solid var\(--line\)/s);
  // Decorations removed, home left-aligned.
  assert.match(css, /\.app \.orb,\s*\.app \.landscape,\s*\.app \.spectrum \{[^}]*display: none !important/s);
  assert.match(css, /\.app \.welcome \{[^}]*text-align: left/s);
  assert.match(css, /\.app \.welcome h1 \{[^}]*letter-spacing: -0\.035em/s);
  // Document-style conversation measure and user turns.
  assert.match(css, /\.app \.conversation,\s*\.app \.composer-wrap \{[^}]*max-width: 840px/s);
  assert.match(css, /\.app \.question \{[^}]*border-radius: 18px/s);
  assert.match(css, /\.app \.answer > svg \{[^}]*border-radius: 11px/s);
  // Composer dock with divided controls row and square blue send.
  assert.match(css, /\.app \.controls \{[^}]*border-top: 1px solid var\(--line\)/s);
  assert.match(css, /\.app \.controls \.send \{[^}]*background: var\(--accent\)/s);
  assert.match(css, /\.app \.controls \.send \{[^}]*border-radius: 999px/s);
});
test("dark surfaces are fully AMOLED black and new entries animate in from blur", () => {
  const css = fs.readFileSync("public/nexus.css", "utf8");
  // Every dark surface token and the explicit dark overrides are pure black;
  // the old near-black greys are gone entirely.
  assert.match(css, /\.app \{[^}]*--side: #000000;/s);
  assert.match(css, /\.app \{[^}]*--glass: #000000;/s);
  assert.match(css, /\.app:not\(\.light\) \.sidebar,[^}]*background: #000000;/s);
  assert.doesNotMatch(css, /#050608|#0a0c10|#0a0d12|#05070a/i);
  // Entrance: blurred + faded + raised settling to crisp, reduced-motion safe.
  assert.match(css, /@keyframes nexus-enter \{[^}]*filter: blur\(12px\)/s);
  assert.match(css, /@keyframes nexus-enter \{[\s\S]*?to \{\s*opacity: 1;\s*filter: blur\(0\);/s);
  assert.match(css, /\.app \.nexus-enter \{[^}]*animation: nexus-enter 0\.8s/s);
  // Streamed prose decodes from blur behind the container, and the live
  // timeline pulses while the model is still generating.
  assert.match(css, /@keyframes nexus-decode \{[^}]*filter: blur\(8px\)/s);
  assert.match(css, /\.app \.nexus-enter \.prose \{[^}]*animation: nexus-decode 0\.8s/s);
  assert.match(css, /@keyframes nexus-live \{/s);
  assert.match(css, /\.app \.answer:has\(\.animate-spin\) \.timeline \{[^}]*animation: nexus-live/s);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.app \.nexus-enter,[\s\S]*?animation: none/s);
  // Only entries created after load animate: restored history is pre-marked.
  const js = fs.readFileSync("public/nexus.js", "utf8");
  assert.match(js, /new WeakSet\(\s*document\.querySelectorAll\("\.answer, \.question"\)/s);
  assert.match(js, /classList\.add\("nexus-enter"\)/);
  assert.match(js, /classList\.remove\("nexus-enter"\)/);
  // Inline animation survives React re-renders rewriting className mid-stream.
  assert.match(js, /entry\.style\.animation =\s*\n?\s*"nexus-enter 0\.8s/s);
  assert.match(js, /entry\.style\.animation = ""/);
});
test("liquid glass material is applied across surfaces with rim light and spring physics", () => {
  const css = fs.readFileSync("public/nexus.css", "utf8");
  // Material tokens: frosted fill, rim light, specular inset, spring curve.
  assert.match(css, /--glass-blur: blur\(18px\) saturate\(160%\);/);
  assert.match(css, /--glass-blur-strong: blur\(26px\) saturate\(180%\);/);
  assert.match(css, /--glass-rim: rgba\(255, 255, 255, 0\.14\);/);
  assert.match(css, /--glass-spec: inset 0 1px 0 rgba\(255, 255, 255, 0\.26\)/);
  assert.match(css, /--spring: cubic-bezier\(0\.175, 0\.885, 0\.32, 1\.35\);/);
  // Shared frosted backdrop (incl. -webkit prefix) on the major surfaces.
  assert.match(css, /\.app :is\(\.sidebar, header, \.composer, \.timeline, \.dropdown, \.modal, \.toast, \.card, \.tiles article, \.question, \.inspector\) \{[^}]*backdrop-filter: var\(--glass-blur\);/s);
  assert.match(css, /-webkit-backdrop-filter: var\(--glass-blur\);/);
  // Ambient glow exists for the glass to refract, in both modes.
  assert.match(css, /\.app:not\(\.light\) \{[^}]*radial-gradient\(640px 420px/s);
  assert.match(css, /\.app\.light \{[^}]*radial-gradient\(640px 420px/s);
  // Tint reserved for primary actions: pill send + New chat glass.
  assert.match(css, /--glass-tint: linear-gradient\(135deg, rgba\(74, 130, 255, 0\.66\)/);
  assert.match(css, /\.app \.controls \.send \{[^}]*background: var\(--glass-tint\)/s);
  assert.match(css, /\.app \.sidebar nav \.new \{[^}]*border-radius: 999px/s);
  assert.match(css, /\.app \.controls \.send:hover \{[^}]*transform: scale\(1\.08\)/s);
  assert.match(css, /\.app \.controls \.send:active \{[^}]*transform: scale\(0\.94\)/s);
  // Tiles: springy lift + specular sheen sweep on hover.
  assert.match(css, /\.app \.tiles article:hover \{[^}]*transform: translateY\(-3px\) scale\(1\.015\)/s);
  assert.match(css, /\.app \.tiles article::after \{[^}]*pointer-events: none/s);
  assert.match(css, /\.app \.tiles article:hover::after \{[^}]*transform: translateX\(125%\)/s);
  // Composer focus glow and Files panel glass (outside .app).
  assert.match(css, /\.app \.composer:focus-within \{[^}]*rgb\(47 107 255 \/ 0\.14\)/s);
  assert.match(css, /#nexus-results \{[^}]*backdrop-filter: var\(--glass-blur-strong\);/s);
  // Reduced motion turns the spring physics off.
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.app \.tiles article:hover,[\s\S]*?transform: none;/s);
});
test("liquid glass refracts for real: fitted SDF displacement filters on composer, model and mode selectors", () => {
  const css = fs.readFileSync("public/nexus.css", "utf8");
  const shell = fs.readFileSync("public/workspace.html", "utf8");
  const js = fs.readFileSync("public/nexus.js", "utf8");
  // Filters are built into a shared hidden SVG by the engine at runtime.
  assert.match(shell, /<svg id="nexus-lg-filters"/);
  assert.doesNotMatch(shell, /id="nexus-glass"/);
  // Engine: support-gated, SDF map from real geometry, three channel
  // passes screen-blended, edge-masked composite (clear centre), fitted
  // to the surfaces the user named plus the whole glass family.
  assert.match(js, /CSS\.supports\("backdrop-filter", 'url\("#nexus-lg"\)'\)/);
  assert.match(js, /const depthAt = \(x, y, w, h, r\) =>/);
  assert.match(js, /feDisplacementMap/);
  assert.match(js, /mode: "screen"/);
  assert.match(js, /operator: "in", result: "edge"/);
  assert.match(js, /new ResizeObserver/);
  assert.match(js, /new MutationObserver/);
  assert.match(js, /"\.composer",\s*"\.controls \.model",\s*"\.controls \.mode",/s);
  assert.match(js, /el\.style\.backdropFilter = `url\("#\$\{id\}"\) saturate\(1\.18\)`;/);
  // No blur anywhere in the refraction path, and no CSS url() stack left:
  // refraction is inline-only per fitted surface; the stylesheet keeps
  // the frosted fallback for unsupported browsers.
  assert.doesNotMatch(js, /feGaussianBlur/);
  assert.doesNotMatch(css, /backdrop-filter: url\(/);
  assert.doesNotMatch(css, /nexus-refract/);
  // Fills lightened so the displaced backdrop reads through, ambient glow
  // the rim bends strengthened, tint translucent.
  assert.match(css, /background-color: rgb\(7 9 13 \/ 0\.38\);/);
  assert.match(css, /rgba\(47, 107, 255, 0\.22\)/);
  assert.match(css, /--glass-tint: linear-gradient\(135deg, rgba\(74, 130, 255, 0\.66\)/);
});
