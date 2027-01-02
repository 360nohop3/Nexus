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
    /nexus-shell-v52-cancel-and-write-safety-8zroeQs/,
  );
  assert.match(
    fs.readFileSync("public/sw.js", "utf8"),
    /tessdata\.projectnaptha\.com/,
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
  assert.match(css, /\.app \.controls \.send \{[^}]*border-radius: 12px/s);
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
  assert.match(css, /@keyframes nexus-enter \{[^}]*filter: blur\(6px\)/s);
  assert.match(css, /@keyframes nexus-enter \{[\s\S]*?to \{\s*opacity: 1;\s*filter: blur\(0\);/s);
  assert.match(css, /\.app \.nexus-enter \{[^}]*animation: nexus-enter 0\.55s/s);
  // No nested blur on streamed prose: double-filtering repainted tokens
  // blocky mid-stream. One gentle container pass only. The old
  // execution-steps timeline is gone; the live status feed has its own
  // spinner instead.
  assert.doesNotMatch(css, /nexus-decode/);
  assert.match(css, /\.app \.nexus-enter \.prose \{[^}]*animation: none/s);
  assert.doesNotMatch(css, /@keyframes nexus-enter \{[^}]*scale\(/s);
  assert.match(css, /\.nexus-status-feed \{/s);
  assert.match(css, /@keyframes nexus-spin \{/s);
  assert.doesNotMatch(css, /\.timeline \{/);
  assert.doesNotMatch(css, /nexus-live/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.app \.nexus-enter,[\s\S]*?animation: none/s);
  // Only entries created after load animate: restored history is pre-marked.
  const js = fs.readFileSync("public/nexus.js", "utf8");
  assert.match(js, /new WeakSet\(\s*document\.querySelectorAll\("\.answer, \.question"\)/s);
  assert.match(js, /classList\.add\("nexus-enter"\)/);
  assert.match(js, /classList\.remove\("nexus-enter"\)/);
  // Inline animation survives React re-renders rewriting className mid-stream.
  assert.match(js, /entry\.style\.animation =\s*\n?\s*"nexus-enter 0\.55s/s);
  assert.match(js, /entry\.style\.animation = ""/);
});

test("connectors panel and status endpoint are wired", () => {
  const js = fs.readFileSync("public/nexus.js", "utf8");
  const css = fs.readFileSync("public/nexus.css", "utf8");
  assert.match(js, /nexus-connectors-toggle/);
  assert.match(js, /\/api\/connectors\/status/);
  assert.match(css, /#nexus-connectors \{/);
  assert.ok(fs.existsSync("src/pages/api/connectors/status.js"));
  assert.ok(fs.existsSync("src/lib/connectors.mjs"));
});

test("Top 10 coding connectors panel renders the ranked catalog", () => {
  const js = fs.readFileSync("public/nexus.js", "utf8");
  const css = fs.readFileSync("public/nexus.css", "utf8");
  assert.match(js, /Top 10 coding connectors/);
  assert.match(js, /nexus-connector-list/);
  assert.match(js, /data\.connectors/);
  assert.match(css, /\.nexus-connector-rank/);
  assert.match(css, /\.nexus-connector\.is-on/);
  // Server-enforced write confirmations: card UI + approve endpoint.
  assert.match(js, /approval_required/);
  // Per-user GitHub OAuth: Connect/Disconnect button wiring.
  assert.match(js, /\/api\/connectors\/github\/connect/);
  assert.match(js, /\/api\/connectors\/github\/disconnect/);
  assert.match(js, /Connect GitHub/);
  assert.match(js, /Disconnect GitHub/);
  // Per-connector auto-approve toggles (default off, Neon excluded).
  assert.match(js, /nexus-autoapprove-/);
  assert.match(js, /Auto-approve writes/);
  assert.match(js, /autoApprovable/);
  assert.match(css, /\.nexus-connector-switch/);
  // "Get token" help link per unconnected connector.
  assert.match(js, /Get token/);
  assert.match(js, /tokenUrl/);
  assert.match(css, /\.nexus-connector-token/);
  assert.match(css, /\.nexus-connector-connect/);
  assert.ok(fs.existsSync("src/pages/api/connectors/github/connect.js"));
  assert.ok(fs.existsSync("src/pages/api/connectors/github/callback.js"));
  assert.ok(fs.existsSync("src/pages/api/connectors/github/disconnect.js"));
  assert.match(js, /\/api\/connectors\/approve/);
  assert.match(js, /showApprovalCard/);
  assert.match(js, /Create GitHub issue/);
  assert.match(js, /Fork GitHub repository/);
  assert.match(js, /wantsOutputs/);
  assert.match(js, /invalid_token/);
  assert.match(js, /missing_setting/);
  assert.match(css, /\.nexus-approval-card/);
  assert.ok(fs.existsSync("src/pages/api/connectors/approve.js"));
  // Direct local setup (npm run setup, no Vercel) + friendly in-app sign-in.
  assert.ok(fs.existsSync("scripts/setup.mjs"));
  assert.ok(fs.existsSync("README.md"));
  assert.ok(fs.existsSync("scripts/test-github-connector.mjs"));
  assert.match(fs.readFileSync("package.json", "utf8"), /"test:github": "node scripts\/test-github-connector\.mjs"/);
  assert.match(fs.readFileSync("package.json", "utf8"), /"setup": "node scripts\/setup\.mjs"/);
  assert.match(js, /nexus-access-key/);
  assert.match(js, /promptAccessKey/);
  assert.match(js, /apiFetch\(/);
  assert.match(css, /\.nexus-login-card/);
});

test("live status feed replaces the old progress timeline", () => {
  const js = fs.readFileSync("public/nexus.js", "utf8");
  const sw = fs.readFileSync("public/sw.js", "utf8");
  assert.match(js, /nexus-status-feed/);
  assert.match(js, /chat-status\.mjs/);
  assert.doesNotMatch(js, /chat-progress|expandLiveTimelines|ActivityTimeline/);
  assert.doesNotMatch(sw, /chat-progress/);
  assert.match(sw, /chat-status\.mjs/);
  assert.ok(fs.existsSync("public/chat-status.mjs"));
  assert.ok(!fs.existsSync("public/chat-progress.mjs"));
});

test("tools bridge panel, status chips and endpoint are wired", () => {
  const js = fs.readFileSync("public/nexus.js", "utf8");
  const css = fs.readFileSync("public/nexus.css", "utf8");
  assert.match(js, /nexus-tools-bridge/);
  assert.match(js, /\/api\/tools\/bridge/);
  assert.match(js, /nexus-tool-chip/);
  assert.match(js, /Runs in browser/);
  assert.match(js, /Server key ready/);
  assert.match(css, /#nexus-tools-bridge \{/);
  assert.match(css, /\.nexus-tool-chip\.is-key/);
  assert.ok(fs.existsSync("src/pages/api/tools/bridge.js"));
  assert.ok(fs.existsSync("src/lib/tool-bridge.mjs"));
});

test("legal pages, 404 page, shell meta and security headers exist", () => {
  const privacy = fs.readFileSync("src/app/privacy/page.tsx", "utf8");
  assert.match(privacy, /Privacy Policy/);
  assert.match(privacy, /session storage/);
  const terms = fs.readFileSync("src/app/terms/page.tsx", "utf8");
  assert.match(terms, /Terms of Service/);
  const notFound = fs.readFileSync("src/app/not-found.tsx", "utf8");
  assert.match(notFound, /404/);
  assert.match(notFound, /href="\/privacy"/);
  const shell = fs.readFileSync("public/workspace.html", "utf8");
  assert.match(shell, /name="description"/);
  assert.match(shell, /property="og:title"/);
  assert.match(shell, /<noscript>/);
  const manifest = JSON.parse(
    fs.readFileSync("public/manifest.webmanifest", "utf8"),
  );
  assert.equal(manifest.lang, "en");
  assert.equal(manifest.id, "/");
  const config = fs.readFileSync("next.config.ts", "utf8");
  for (const header of [
    "X-Content-Type-Options",
    "Referrer-Policy",
    "X-Frame-Options",
  ])
    assert.ok(config.includes(header), header + " header configured");
});

test("OLED theme, rainbow buffering and motion are wired", () => {
  const css = fs.readFileSync("public/nexus.css", "utf8");
  assert.match(css, /\.app\.oled \{[^}]*--accent: #ffffff;/s);
  assert.match(css, /\.app\.oled \{[^}]*--bg: #000000;/s);
  assert.doesNotMatch(
    css.match(/\.app\.oled \{[^}]*\}/s)[0],
    /#2f6bff|#4ade80|#3ecf8e/i,
    "OLED tokens stay strictly black and white",
  );
  assert.match(css, /@keyframes nexusHue/);
  assert.match(css, /nexusBufferSlide/);
  assert.match(css, /#nexus-connectors\.is-loading::before/);
  assert.match(css, /\.nexus-status-feed:has\(\.nexus-spinner\)::before/);
  assert.match(css, /html\.nexus-oled \.nexus-spinner/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  const js = fs.readFileSync("public/nexus.js", "utf8");
  assert.match(js, /nexus-theme-mode/);
  assert.match(js, /nexus-theme-toggle/);
  assert.match(js, /"oled"/);
  assert.match(js, /is-loading/);
});

test("popup pops, flying send cube and freeze-proof buffering are wired", () => {
  const css = fs.readFileSync("public/nexus.css", "utf8");
  const js = fs.readFileSync("public/nexus.js", "utf8");
  // Popup surfaces: shell dropdowns (add-files/mode/models/workspace),
  // modals/sheets, toast, and our Files + Connectors panels all pop with
  // a scale-and-rise; model and workspace dropdowns grow from the corner
  // nearest their trigger button.
  assert.match(css, /\.app \.dropdown \{[^}]*nexusPopUp/s);
  assert.match(css, /\.app \.dropdown\.right-0 \{[^}]*bottom right/s);
  assert.match(css, /\.app \.dropdown\.below \{[^}]*top left/s);
  assert.match(css, /\.app \.modal \{[^}]*nexusModalPop/s);
  assert.match(css, /\.app \.modal\.sheet \{[^}]*nexusSheetIn/s);
  assert.match(css, /\.app \.backdrop \{[^}]*nexusFadeIn/s);
  assert.match(css, /#nexus-results:not\(\[hidden\]\) \{[^}]*nexusPopUp/s);
  assert.match(css, /#nexus-connectors:not\(\[hidden\]\) \{[^}]*nexusPopUp/s);
  assert.match(css, /\.app\.nexus-theme-pop/s);
  // Flying send cube: 3D faces in CSS, launch + retarget logic in JS,
  // strictly black-and-white under OLED, off under reduced motion.
  assert.match(css, /\.nexus-send-cube \{/);
  assert.match(css, /\.nexus-cube-face\.is-front \{/);
  assert.match(css, /html\.nexus-oled \.nexus-cube-face\.is-front/s);
  assert.match(js, /launchSendCube/);
  assert.match(js, /nexus-cube-inner/);
  assert.match(js, /querySelectorAll\("\.question"\)/);
  // Buffering must stay cheap: no hue-rotate filter stacked on shell
  // spinners, no box-shadow pulse layered on the sliding spectrum bar.
  assert.doesNotMatch(css, /\.app \.animate-spin \{[^}]*nexusHue/s);
  assert.doesNotMatch(css, /nexusBufferSlide[^;]*nexusGlowPulse/s);
  // Status feed rebuilds are skipped when nothing changed, so the
  // spinner node (and its animation) is never restarted mid-work.
  assert.match(js, /_feedSignature/);
  assert.match(js, /el\.childElementCount/);
});

test("auto-approve switch stays locked until its connector is connected", () => {
  const js = fs.readFileSync("public/nexus.js", "utf8");
  const css = fs.readFileSync("public/nexus.css", "utf8");
  // The switch renders disabled unless the probed status is connected,
  // shows unchecked while locked (a saved ON preference reappears on
  // reconnect), and says so in its label.
  assert.match(js, /canAutoApprove = cStatus === "connected"/);
  assert.match(js, /sw\.disabled = !canAutoApprove/);
  assert.match(js, /sw\.checked =\s*\n?\s*canAutoApprove &&/);
  assert.match(js, /accountAuto\[c\.id\]/);
  assert.match(js, /Auto-approve writes \(connect first\)/);
  assert.match(css, /\.nexus-connector-switch:disabled \{/);
  assert.match(
    css,
    /\.nexus-connector-auto:has\(\.nexus-connector-switch:disabled\)/,
  );
});

test("the premium page is what the site root serves", () => {
  const config = fs.readFileSync("next.config.ts", "utf8");
  assert.match(config, /source: "\/", destination: "\/liquid-glass\.html"/);
  assert.match(config, /source: "\/workspace", destination: "\/workspace\.html"/);
  assert.ok(fs.existsSync("public/liquid-glass.html"));
  assert.ok(fs.existsSync("public/workspace.html"));
  // the premium page must not depend on relative asset paths now that it
  // lives at "/" (rewrites keep the URL path, so relative would 404)
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  const relative = [...html.matchAll(/(?:src|href)="(?!https?:|\/|#|data:|mailto:)([^"]+)"/g)]
    .map((m) => m[1])
    .filter((url) => !url.includes("${"));
  assert.deepEqual(relative, [], `relative asset references at root: ${relative.join(", ")}`);
});

test("liquid-glass page is the premium implementation, really wired", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  // the premium design: AMOLED graph field, busy tracking, theme popover
  assert.match(html, /uAmoled/);
  assert.match(html, /const track=fn/);
  assert.match(html, /pop\.id='tp'/);
  assert.match(html, /cubic-bezier\(\.22,1,\.36,1\)/);
  assert.match(html, /What are you working on\?/);
  assert.doesNotMatch(html, /, Sam\./);

  // real backend wiring: connectors, OAuth, approvals, chat, models, upload
  assert.match(html, /\/api\/connectors\/status/);
  assert.match(html, /nexus-connector-tokens-v1/);
  assert.match(html, /\/api\/connectors\/github\/connect/);
  assert.match(html, /\/api\/connectors\/approve/);
  assert.match(html, /\/api\/guest\/chat/);
  assert.match(html, /\/api\/guest\/models/);
  assert.match(html, /\/api\/guest\/upload/);
  assert.match(html, /chat-stream\.mjs/);
});

test("liquid glass stays on the real surfaces, and never silently dies", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  // the surfaces the shader refracts: composer, both message cards, jump bubble
  assert.match(html, /<form class="composer boot" id="composer" data-g="chrome"/);
  assert.match(html, /class="user[^"]*" data-g="content"/);
  assert.match(html, /class="ai rise" data-g="content"/);
  assert.match(html, /id="bJump" aria-label="Jump to the latest message" data-g="chrome"/);
  // while GL is alive those elements must not paint their own opaque plate
  assert.match(html, /body\.gl \.user,body\.gl \.ai,body\.gl \.composer\{background:transparent/);
  // without a GPU they are frosted glass with a rim, not flat cards
  assert.match(html, /body\.nogl \.user,body\.nogl \.ai,body\.nogl \.composer/);
  assert.match(html, /backdrop-filter:blur\(20px\) saturate\(1\.7\)/);
  // the three merging droplets keep merging through a goo field
  assert.match(html, /<filter id="goo"/);
  assert.match(html, /body\.nogl \.think \.orbit\{filter:url\(#goo\)\}/);
  // a lost or refused context is retried, never a one-way trip to flat
  assert.match(html, /function bootGlass\(\)\{/);
  assert.match(html, /function retryGlass\(\)\{/);
  assert.match(html, /addEventListener\('webglcontextrestored'/);
  assert.match(html, /addEventListener\('pageshow',\(\)=>setTimeout\(retryGlass/);
  assert.match(html, /window\.__nexusGlass=/);
  // the shape budget steps down rather than dropping the whole glass layer
  assert.match(html, /const glassSrc=n=>HEAD/);
  assert.match(html, /for\(const n of \[N,24,16,12,8\]\)/);
});

test("artifact canvas, share viewer and MCP apps are wired into the premium page", () => {
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  // Artifact canvas: side panel, version history, highlight-to-edit, share.
  assert.match(html, /pgCanvasOpen/);
  assert.match(html, /nexus-artifact-versions-v1/);
  assert.match(html, /nexusArtifactSelection/);
  assert.match(html, /artifact-render\.mjs/);
  assert.match(html, /Open in canvas/);
  // MCP apps: bridge-backed discovery/call/read, sandboxed ui:// panels.
  assert.match(html, /mcp-apps\.mjs/);
  assert.match(html, /MCP Apps/);
  assert.match(html, /\/mcp-apps\.mjs/);
  // Share links carry payloads in the fragment, never to the server.
  assert.match(html, /\/artifact\.html#/);

  const viewer = fs.readFileSync("public/artifact.html", "utf8");
  assert.match(viewer, /type="module"/);
  assert.match(viewer, /artifact-render\.mjs/);
  assert.match(viewer, /allow-scripts/);
  assert.doesNotMatch(viewer, /allow-same-origin/);
  assert.doesNotMatch(viewer, /, Sam\./);

  assert.ok(fs.existsSync("public/artifact-render.mjs"));
  assert.ok(fs.existsSync("public/mcp-apps.mjs"));
});

test("connector skills stay docs-only until their tools are enabled", () => {
  const core = fs.readFileSync("src/lib/core.mjs", "utf8");
  assert.match(core, /connectorSkillsText/);
  const skills = fs.readFileSync("src/lib/skills.mjs", "utf8");
  assert.match(skills, /export function connectorSkillsText/);
  assert.match(skills, /Connector playbooks/);
});

test("interactive widgets are wired into both UIs and the system prompt", () => {
  const schema = fs.readFileSync("public/widgets-schema.mjs", "utf8");
  const widgets = fs.readFileSync("public/widgets.mjs", "utf8");
  const prompt = fs.readFileSync("src/lib/widget-prompt.mjs", "utf8");
  const core = fs.readFileSync("src/lib/core.mjs", "utf8");

  // protocol + all renderers exist in the shared module
  assert.match(schema, /export const WIDGET_TYPES/);
  assert.match(schema, /export function normalizeWidget/);
  assert.match(schema, /export function createWidgetStream/);
  assert.match(schema, /export function stripWidgets/);
  assert.match(widgets, /export function renderWidget/);
  assert.match(widgets, /export function mountReply/);
  assert.match(widgets, /data-nxw/);
  // miniapps/playgrounds stay sandboxed without same-origin access
  const sandbox = widgets.match(/const SANDBOX = "([^"]+)"/);
  assert.ok(sandbox, "sandbox string present");
  assert.doesNotMatch(sandbox[1], /allow-same-origin/);

  // prompt tells the model how to emit a widget, and core injects it
  assert.match(prompt, /nexus-widget/);
  assert.match(prompt, /widgetPrompt/);
  assert.match(core, /widgetPrompt\(\)/);

  // premium page: filter fences out of the stream, mount after the turn
  const html = fs.readFileSync("public/liquid-glass.html", "utf8");
  assert.match(html, /pgWidgetStream/);
  assert.match(html, /pgMountWidgets/);
  assert.match(html, /pgStripWidgets/);
  assert.match(html, /\/widgets\.mjs/);
  assert.match(html, /pgWidgetSend/);

  // workspace: same protocol through nexus.js
  const js = fs.readFileSync("public/nexus.js", "utf8");
  assert.match(js, /createWidgetStream/);
  assert.match(js, /mountReplyWidgets/);
  assert.match(js, /nexus-widgets/);
  assert.match(js, /nexusWidgetSend/);
  assert.ok(fs.existsSync("public/widgets.mjs"));
  assert.ok(fs.existsSync("public/widgets-schema.mjs"));
  const gallery = fs.readFileSync("public/widgets.html", "utf8");
  assert.match(gallery, /from "\/widgets\.mjs"/, "gallery uses the real renderer");
  assert.match(gallery, /renderWidget\(spec, \{ send \}\)/);
  assert.match(fs.readFileSync("public/nexus.css", "utf8"), /\.app \.nexus-widgets \{/);
});

test("the chart engine is a first-class public module, wired to the widget", () => {
  assert.ok(fs.existsSync("public/charts.mjs"));
  const charts = fs.readFileSync("public/charts.mjs", "utf8");
  const widgets = fs.readFileSync("public/widgets.mjs", "utf8");
  const schema = fs.readFileSync("public/widgets-schema.mjs", "utf8");
  const prompt = fs.readFileSync("src/lib/widget-prompt.mjs", "utf8");
  const sw = fs.readFileSync("public/sw.js", "utf8");

  assert.match(charts, /export const CHART_KINDS/);
  assert.match(charts, /export function chartFigure/);
  assert.match(charts, /export function drawChart/);
  assert.match(charts, /\.nxc-full\{position:fixed/, "tap fills the screen");
  assert.match(charts, /--nxc-1:#/, "premium palette");

  assert.match(widgets, /from "\.\/charts\.mjs"/);
  assert.match(widgets, /chartFigure\(spec\)/);
  assert.match(schema, /from "\.\/charts\.mjs"/);
  assert.match(schema, /normalizeKind\(raw\.kind\)/);
  for (const kind of ["stackedBar", "histogram", "violin", "candlestick", "treemap", "sunburst", "pareto", "gantt", "heatmap", "radar", "waterfall", "funnel", "bubble", "box", "donut", "scatter", "area"]) {
    assert.match(prompt, new RegExp(kind), `prompt knows ${kind}`);
  }
  assert.match(prompt, /versus:true/);

  // the gallery shows every kind, and offline the engine is precached
  const gallery = fs.readFileSync("public/widgets.html", "utf8");
  assert.match(gallery, /Charts — 21 kinds/);
  assert.match(sw, /\/charts\.mjs/);
  assert.match(sw, /nexus-shell-v52-cancel-and-write-safety-8zroeQs/);
});

test("MCP bridge grew tools/call and resources/read behind the same guards", () => {
  const bridge = fs.readFileSync("src/lib/tool-bridge.mjs", "utf8");
  assert.match(bridge, /export async function callMcp/);
  assert.match(bridge, /"tools\/call"/);
  assert.match(bridge, /export async function readMcpResource/);
  assert.match(bridge, /"resources\/read"/);
  assert.match(bridge, /validateEndpoint/);
  assert.match(bridge, /Mcp-Session-Id/);
  assert.match(bridge, /resourceUri/);
});
