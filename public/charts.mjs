// Nexus charts — one offline, dependency-free engine for 20 chart kinds in the
// liquid-glass language: gradient glass fills, hairline glass outlines, a
// curated premium palette, soft colour glow, smooth draw-in and a
// tap-to-fullscreen panel.
//
// Pure SVG built through the DOM, coloured only with CSS variables, so the
// same chart works on the dark page, the day theme and the light workspace.
// No data ever reaches innerHTML; every number is formatted and every label
// goes through textContent.

export const CHART_KINDS = [
  "line", "bar", "pie", "histogram", "scatter", "box", "area", "donut",
  "bubble", "heatmap", "radar", "waterfall", "funnel", "gantt", "treemap",
  "sunburst", "pareto", "candlestick", "stackedBar", "violin", "hbar",
];

export const KIND_LABEL = {
  line: "Line", bar: "Bar", pie: "Pie", histogram: "Histogram", scatter: "Scatter",
  box: "Box plot", area: "Area", donut: "Donut", bubble: "Bubble", heatmap: "Heatmap",
  radar: "Radar", waterfall: "Waterfall", funnel: "Funnel", gantt: "Gantt",
  treemap: "Treemap", sunburst: "Sunburst", pareto: "Pareto", candlestick: "Candlestick",
  stackedBar: "Stacked bar", violin: "Violin", hbar: "Horizontal bar",
};

// Everything a model is likely to write, folded onto the canonical kind.
const ALIASES = {
  line: "line", lines: "line", spline: "line", linechart: "line", curve: "line", graph: "line",
  bar: "bar", bars: "bar", column: "bar", columns: "bar", barchart: "bar", columnchart: "bar",
  hbar: "hbar", barh: "hbar", horizontalbar: "hbar", horizontalbars: "hbar", horizontalbarchart: "hbar",
  ranks: "hbar", ranking: "hbar", topranked: "hbar", leaderboard: "hbar",
  stackedbar: "stackedBar", stacked: "stackedBar", stack: "stackedBar", stackedcolumn: "stackedBar",
  stackedcolumns: "stackedBar", stackedbarchart: "stackedBar",
  pie: "pie", piechart: "pie", doughnutpie: "pie",
  donut: "donut", doughnut: "donut", donutchart: "donut", ring: "donut", ringchart: "donut",
  histogram: "histogram", hist: "histogram", distribution: "histogram", frequency: "histogram",
  scatter: "scatter", scatterplot: "scatter", scatterchart: "scatter", points: "scatter", dotplot: "scatter",
  bubble: "bubble", bubblechart: "bubble", bubbles: "bubble",
  box: "box", boxplot: "box", boxandwhisker: "box", boxchart: "box", quartiles: "box",
  violin: "violin", violinplot: "violin", violinchart: "violin",
  area: "area", areachart: "area", stackedarea: "area", arealine: "area",
  heatmap: "heatmap", heat: "heatmap", matrix: "heatmap", grid: "heatmap", heatmapchart: "heatmap",
  radar: "radar", spider: "radar", polar: "radar", radarchart: "radar", spiderchart: "radar",
  waterfall: "waterfall", bridge: "waterfall", waterfallchart: "waterfall",
  funnel: "funnel", funnelchart: "funnel", pyramid: "funnel",
  gantt: "gantt", ganttchart: "gantt", schedule: "gantt", timelinebars: "gantt",
  treemap: "treemap", treemapchart: "treemap", tree: "treemap", mosaic: "treemap",
  sunburst: "sunburst", sunburstchart: "sunburst", radialtree: "sunburst", ringtree: "sunburst",
  pareto: "pareto", paretochart: "pareto", paretodiagram: "pareto",
  candlestick: "candlestick", ohlc: "candlestick", candle: "candlestick", candles: "candlestick",
  candlestickchart: "candlestick", stock: "candlestick",
};

export function normalizeKind(value) {
  const key = String(value == null ? "" : value).toLowerCase().replace(/[\s_\-/]+/g, "");
  return ALIASES[key] || "line";
}

export function kindLabel(kind) {
  const canonical = normalizeKind(kind);
  return `${KIND_LABEL[canonical]} chart`;
}

// Curated palettes only: no arbitrary hexes, so a chart can never arrive
// looking like a default spreadsheet. Each one is a set of eight hues that
// stay distinguishable on black glass and on paper.
export const PALETTES = ["premium", "aurora", "ember", "tide", "mono", "institutional"];

/* Two surfaces: the app's dark glass, and paper for reports, decks and anything
   that leaves the product. Colour meaning is shared; only the ground changes. */
export const SURFACES = ["dark", "light"];

export function normalizeSurface(value) {
  const key = String(value == null ? "" : value).toLowerCase().trim();
  return SURFACES.includes(key) ? key : "dark";
}

export function normalizePalette(value) {
  const key = String(value == null ? "" : value).toLowerCase().trim();
  return PALETTES.includes(key) ? key : "premium";
}

/* ───────────────────────── styles (injected once) ───────────────────────── */

const CSS = `
/* cyan leads, teal answers: the two hues the product already uses for
   "thinking" and "working", so a chart reads as part of the same interface.
   The palette lives on .nxc-full too — the full-screen panel is appended to
   <body>, outside the figure, and used to render every mark black. */
.nxc,.nxc-full{--nxc-1:#4fe3ff;--nxc-2:#2bdfb4;--nxc-3:#6f9bff;--nxc-4:#a6f2d0;--nxc-5:#a78bfa;--nxc-6:#ffc061;--nxc-7:#ff7d8a;--nxc-8:#bfe4ff;
  --nxc-accent:var(--nxc-1);--nxc-glass:rgba(255,255,255,.34);--nxc-core:rgba(255,255,255,.5);
  --nxc-grid:rgba(255,255,255,.17);--nxc-ink:rgba(240,246,255,.9);
  --nxc-sp:cubic-bezier(.22,1,.36,1)}
.nxc{position:relative;color:var(--nxw-fg,#eef0f3)}
.nxc[data-palette="aurora"],.nxc-full[data-palette="aurora"],.nxw-chart[data-palette="aurora"]{--nxc-1:#6ee7c8;--nxc-2:#7aa8ff;--nxc-3:#a48bff;--nxc-4:#5fd0f0;--nxc-5:#b8f2a8;--nxc-6:#8f9bff;--nxc-7:#59e0d0;--nxc-8:#c9a8ff}
.nxc[data-palette="ember"],.nxc-full[data-palette="ember"],.nxw-chart[data-palette="ember"]{--nxc-1:#ffb27a;--nxc-2:#ff8f6b;--nxc-3:#f6d06b;--nxc-4:#f2798b;--nxc-5:#ffc48a;--nxc-6:#e8a0ff;--nxc-7:#ffdca8;--nxc-8:#ff9f7a}
.nxc[data-palette="tide"],.nxc-full[data-palette="tide"],.nxw-chart[data-palette="tide"]{--nxc-1:#66d9ff;--nxc-2:#7f9bff;--nxc-3:#4fd1c5;--nxc-4:#8ad6ff;--nxc-5:#a6c8ff;--nxc-6:#5ee0e0;--nxc-7:#b9e6ff;--nxc-8:#8f8bf6}
.nxc[data-palette="mono"],.nxc-full[data-palette="mono"],.nxw-chart[data-palette="mono"]{--nxc-1:#e8ecf4;--nxc-2:#aab4c6;--nxc-3:#cfd6e4;--nxc-4:#8c96a8;--nxc-5:#f2f5fa;--nxc-6:#b8c2d4;--nxc-7:#dbe2ee;--nxc-8:#9aa4b8}
/* institutional: muted blue, teal, slate, amber and red with fixed meaning —
   the palette of research notes and board packs, not of a landing page */
.nxc[data-palette="institutional"],.nxc-full[data-palette="institutional"],.nxw-chart[data-palette="institutional"]{--nxc-1:#4f8ad2;--nxc-2:#35a08a;--nxc-3:#8c96a8;--nxc-4:#c08a3f;--nxc-5:#b4626b;--nxc-6:#5c6c8a;--nxc-7:#79906f;--nxc-8:#8e7d9e;
  --nxc-glass:rgba(23,32,48,.2);--nxc-core:rgba(255,255,255,.55)}
/* paper: the same chart on a light ground, for reports and handouts */
.nxc[data-surface="light"],.nxc-full[data-surface="light"],.nxw-chart[data-surface="light"]{
  --nxc-ink:#1f2733;--nxc-grid:rgba(23,32,48,.13);--nxc-glass:rgba(23,32,48,.22);--nxc-core:#ffffff}
.nxc[data-surface="light"]{color:#1f2733}
.nxc[data-surface="light"] .nxc-plot,.nxc-full[data-surface="light"] .nxc-plot,.nxw-chart[data-surface="light"] .nxc-plot{
  background:linear-gradient(180deg,#fcfdfe,#f2f4f8);border-color:rgba(23,32,48,.14);
  box-shadow:inset 0 1px 0 #fff,0 1px 2px rgba(16,24,40,.07)}
.nxc[data-surface="light"] .nxc-plot:hover,.nxc[data-surface="light"] .nxc-plot:focus-within{border-color:rgba(23,32,48,.26)}
body[data-theme="day"] .nxc[data-surface="light"] .nxc-plot,.app.light .nxc[data-surface="light"] .nxc-plot{background:linear-gradient(180deg,#fcfdfe,#f1f4f8)}
.nxc[data-surface="light"] .nxc-legend,.nxc[data-surface="light"] .nxc-hint{color:#243040}
.nxc[data-surface="light"] .nxc-expand{color:#243040;border-color:rgba(23,32,48,.18);background:rgba(23,32,48,.05)}
.nxc[data-surface="light"] .nxc-expand:hover{background:rgba(23,32,48,.1)}
.nxc[data-surface="light"] .nxc-swatch{border-color:rgba(23,32,48,.2)}
.nxc[data-surface="light"] .nxc-palettes span{color:#5a6675}
.nxc-full[data-surface="light"] .nxc-full-inner{background:linear-gradient(180deg,#ffffff,#f7f9fc);border-color:rgba(23,32,48,.14);
  box-shadow:0 40px 120px -60px rgba(16,24,40,.5),inset 0 1px 0 #fff}
.nxc-full[data-surface="light"] .nxc-full-head{color:#1f2733}
.nxc-full[data-surface="light"] .nxc-close{color:#243040;border-color:rgba(23,32,48,.16);background:rgba(23,32,48,.05)}
.nxw-chart[data-surface="light"]{background:linear-gradient(180deg,#fdfefe,#f4f6f9)!important;color:#1f2733;
  border-color:rgba(23,32,48,.14)!important;box-shadow:0 1px 2px rgba(16,24,40,.06)!important}
.nxw-chart[data-surface="light"] b,.nxw-chart[data-surface="light"] .nxw-sub{color:#243040}
.nxw-chart[data-surface="light"] .nxw-tag{color:#5a6675;border-color:rgba(23,32,48,.16);background:rgba(23,32,48,.05)}
.nxw-chart[data-surface="light"] .nxw-btn{color:#243040;border-color:rgba(23,32,48,.18);background:rgba(255,255,255,.7)}
.nxw-chart[data-surface="light"] .nxw-table th,.nxw-chart[data-surface="light"] .nxw-table td{color:#243040;border-color:rgba(23,32,48,.12)}
body[data-theme="day"] .nxc,body[data-theme="day"] .nxc-full,.app.light .nxc,.app.light .nxc-full{--nxc-1:#0a7d95;--nxc-2:#0a7a64;--nxc-3:#3a5bd0;--nxc-4:#2f8f6f;--nxc-5:#6d4bd0;--nxc-6:#8a6100;--nxc-7:#b02f4a;--nxc-8:#2a6ea8;
  --nxc-glass:rgba(16,20,40,.22);--nxc-core:rgba(255,255,255,.72);--nxc-grid:rgba(20,26,50,.18);--nxc-ink:rgba(12,18,34,.92)}
.nxw-chart{--nxc-accent:var(--nxc-1,#8f8bf6);border-color:var(--nxw-line,rgba(255,255,255,.14))!important;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.06);
  transition:box-shadow .5s var(--nxc-sp),border-color .5s var(--nxc-sp)}
body[data-theme="day"] .nxw-chart,.app.light .nxw-chart{--nxc-accent:#0a7d95;border-color:rgba(20,26,50,.16)!important;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.7)}
.nxc-plot{position:relative;border-radius:16px;padding:7px 5px 3px;isolation:isolate;overflow:hidden;cursor:zoom-in;
  background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.014));
  border:1px solid var(--nxw-line,rgba(255,255,255,.14));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.09);
  transition:box-shadow .55s var(--nxc-sp),border-color .55s var(--nxc-sp),background .55s var(--nxc-sp)}
.nxc-plot:hover,.nxc-plot:focus-within{
  border-color:rgba(255,255,255,.24);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.14)}
body[data-theme="day"] .nxc-plot,.app.light .nxc-plot{background:linear-gradient(180deg,rgba(255,255,255,.86),rgba(255,255,255,.64));
  border-color:rgba(20,26,50,.14);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.9)}
.nxc-svg{display:block;width:100%;height:auto;position:relative;z-index:1;overflow:visible}
.nxc-expand{position:absolute;top:7px;right:7px;z-index:3;width:27px;height:27px;display:grid;place-items:center;
  font:inherit;font-size:12px;line-height:1;border-radius:9px;cursor:pointer;color:var(--nxw-fg,#eef0f3);
  border:1px solid var(--nxw-line,rgba(255,255,255,.16));
  background:rgba(255,255,255,.07);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.16);
  opacity:.62;transition:opacity .3s var(--nxc-sp),transform .3s var(--nxc-sp)}
.nxc-plot:hover .nxc-expand,.nxc-expand:focus-visible{opacity:1;transform:translateY(-1px)}
.nxc-palettes{display:flex;align-items:center;gap:6px;margin-top:9px}
.nxc-palettes span{font-size:10px;letter-spacing:.09em;text-transform:uppercase;color:var(--nxw-fg2,rgba(232,236,244,.66));margin-right:2px}
.nxc-swatch{width:17px;height:17px;padding:0;border-radius:50%;cursor:pointer;flex:none;
  border:1px solid rgba(255,255,255,.16);opacity:.5;
  box-shadow:inset 0 0 0 1.5px rgba(0,0,0,.28);
  transition:opacity .28s var(--nxc-sp),transform .28s var(--nxc-sp),box-shadow .28s var(--nxc-sp)}
.nxc-swatch:hover{opacity:.85;transform:translateY(-1px)}
.nxc-swatch[aria-pressed="true"]{opacity:1;box-shadow:0 0 0 1.5px rgba(255,255,255,.5),inset 0 0 0 1.5px rgba(0,0,0,.3)}
.nxc-swatch[data-palette="premium"]{background:linear-gradient(140deg,#4fe3ff,#2bdfb4);color:#4fe3ff}
.nxc-swatch[data-palette="aurora"]{background:linear-gradient(140deg,#6ee7c8,#7aa8ff);color:#6ee7c8}
.nxc-swatch[data-palette="ember"]{background:linear-gradient(140deg,#ffb27a,#f2798b);color:#ffb27a}
.nxc-swatch[data-palette="tide"]{background:linear-gradient(140deg,#66d9ff,#7f9bff);color:#66d9ff}
.nxc-swatch[data-palette="mono"]{background:linear-gradient(140deg,#e8ecf4,#aab4c6);color:#e8ecf4}
.nxc-swatch[data-palette="institutional"]{background:linear-gradient(140deg,#4f8ad2,#35a08a);color:#4f8ad2}
.nxc-hint{display:flex;align-items:center;gap:7px;margin:7px 2px 0;font-size:11px;letter-spacing:.02em;color:var(--nxw-fg2,rgba(232,236,244,.66))}
.nxc-hint b{font-weight:560;color:color-mix(in srgb,var(--nxc-accent) 78%,var(--nxw-fg,#eef0f3))}
.nxc-legend{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:10px;font-size:12.5px;color:var(--nxw-fg,#eef0f3);opacity:.86}
.nxc-key{display:inline-flex;align-items:center;gap:6px}
.nxc-key i{width:10px;height:10px;border-radius:3px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.28)}
.nxc-full{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:12px;
  background:radial-gradient(130% 110% at 50% -10%,rgba(12,14,22,.72),rgba(5,6,9,.94));
  backdrop-filter:blur(24px) saturate(150%);-webkit-backdrop-filter:blur(24px) saturate(150%);
  animation:nxcFade .26s var(--nxc-sp) both;overscroll-behavior:contain}
body[data-theme="day"] .nxc-full,.app.light .nxc-full{background:radial-gradient(130% 110% at 50% -10%,rgba(240,243,250,.72),rgba(226,230,240,.95))}
.nxc-full-inner{width:min(1180px,100%);max-height:calc(100dvh - 24px);overflow:auto;
  border-radius:22px;padding:15px 17px 17px;
  border:1px solid rgba(255,255,255,.16);
  background:linear-gradient(180deg,rgba(20,23,31,.93),rgba(11,13,18,.95));
  box-shadow:0 50px 140px -60px #000,0 0 0 1px rgba(255,255,255,.06),inset 0 1px 0 rgba(255,255,255,.16);
  animation:nxcLift .42s var(--nxc-sp) both}
body[data-theme="day"] .nxc-full-inner,.app.light .nxc-full-inner{background:linear-gradient(180deg,rgba(255,255,255,.95),rgba(250,251,255,.97));
  border-color:rgba(20,26,50,.16)}
.nxc-full-head{display:flex;align-items:center;gap:10px;margin:0 0 10px}
.nxc-full-head b{flex:1;min-width:0;font-size:15.5px;line-height:1.24;font-weight:600;letter-spacing:-.01em;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.nxc-full-head span{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--nxw-fg2,rgba(232,236,244,.8));white-space:nowrap}
.nxc-close{width:30px;height:30px;flex:none;border-radius:10px;display:grid;place-items:center;font:inherit;font-size:12px;cursor:pointer;
  color:inherit;border:1px solid var(--nxw-line,rgba(255,255,255,.14));background:rgba(255,255,255,.06)}
.nxc-close:hover{background:rgba(255,255,255,.13)}
.nxc-full .nxc-plot{cursor:zoom-out;border-radius:18px}
/* the panel is grown from the card it was tapped from (FLIP), so the CSS
   entrances stand down and only the JS timeline runs */
.nxc-full.nxc-flip{animation:none}
.nxc-full.nxc-flip .nxc-full-inner{animation:none;will-change:transform,opacity}
.nxc-ghost{position:fixed;inset:0;z-index:2147483001;display:grid;place-items:center;padding:12px;pointer-events:none;
  background:transparent;animation:nxcGhostOut .34s var(--nxc-sp) forwards}
.nxc-ghost .nxc-full-inner{box-shadow:0 40px 120px -50px #000}
.nxc-ripple{position:fixed;z-index:2147482999;border-radius:50%;pointer-events:none;
  background:radial-gradient(closest-side,rgba(255,255,255,.3),transparent 72%);
  animation:nxcRipple .9s var(--nxc-sp) forwards}
.nxc-sweep{position:absolute;inset:0;border-radius:inherit;overflow:hidden;pointer-events:none;z-index:2}
.nxc-sweep::before{content:"";position:absolute;top:-30%;bottom:-30%;width:52%;left:-60%;
  background:linear-gradient(100deg,transparent,rgba(255,255,255,.18) 44%,rgba(255,255,255,.1) 54%,transparent 78%);
  filter:blur(2px);transform:skewX(-9deg);animation:nxcSweep .95s var(--nxc-sp) .1s both}
.nxc-anim .nxc-val{animation:nxcFadeUp .5s var(--nxc-sp) both}
@keyframes nxcRipple{from{transform:scale(.16);opacity:.85}to{transform:scale(2.4);opacity:0}}
@keyframes nxcSweep{from{left:-60%}to{left:118%}}
@keyframes nxcFadeUp{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
@keyframes nxcGhostOut{to{opacity:0}}
.nxc-full .nxc-legend{font-size:12.5px;margin-top:12px}
.nxc-anim .nxc-line{stroke-dasharray:1;stroke-dashoffset:1;animation:nxcDraw 1.15s var(--nxc-sp) forwards}
.nxc-anim .nxc-bar{transform-box:fill-box;transform-origin:bottom;animation:nxcRiseUp .66s var(--nxc-sp) both}
.nxc-anim .nxc-side{transform-box:fill-box;transform-origin:left;animation:nxcSlide .7s var(--nxc-sp) both}
.nxc-anim .nxc-slice{transform-box:fill-box;transform-origin:center;animation:nxcPop .62s var(--nxc-sp) both}
.nxc-anim .nxc-pt{transform-box:fill-box;transform-origin:center;animation:nxcDot .52s var(--nxc-sp) both}
.nxc-anim .nxc-cell{animation:nxcDot .5s var(--nxc-sp) both}
@keyframes nxcDraw{to{stroke-dashoffset:0}}
@keyframes nxcRiseUp{from{transform:scaleY(.03);opacity:.25}to{transform:scaleY(1);opacity:1}}
@keyframes nxcSlide{from{transform:scaleX(.02);opacity:.3}to{transform:scaleX(1);opacity:1}}
@keyframes nxcPop{from{transform:scale(.84);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes nxcDot{from{transform:scale(.35);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes nxcFade{from{opacity:0}to{opacity:1}}
@keyframes nxcLift{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.nxc-anim *{animation:none!important}.nxc-plot::before{animation:none!important}.nxc-full,.nxc-full-inner,.nxc-ripple,.nxc-sweep::before,.nxc-ghost{animation:none!important}}
`;

let stylesMounted = false;

export function ensureChartStyles(doc) {
  const target = doc || (typeof document !== "undefined" ? document : null);
  if (!target?.head || stylesMounted) return;
  const tag = target.createElement("style");
  tag.id = "nxc-styles";
  tag.textContent = CSS;
  target.head.append(tag);
  stylesMounted = true;
}

/* ───────────────────────────── small helpers ───────────────────────────── */

const NS = "http://www.w3.org/2000/svg";
const r = (n) => Math.round(n * 10) / 10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const finite = (v) => typeof v === "number" && Number.isFinite(v);

const tidy = (n) => String(Math.round(n * 10) / 10);

const fmt = (v) => {
  if (!finite(v)) return "—";
  const abs = Math.abs(v);
  if (abs >= 1000000) return `${tidy(v / 1000000)}M`;
  if (abs >= 1000) return `${tidy(v / 1000)}k`;
  if (abs >= 10) return String(Math.round(v));
  if (abs >= 1) return String(Math.round(v * 10) / 10);
  if (v === 0) return "0";
  return String(Math.round(v * 100) / 100);
};

const short = (value, max = 10) => {
  const text = String(value == null ? "" : value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

function svg(doc, tag, attrs = {}, ...kids) {
  const node = doc.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === "text") node.textContent = String(value);
    else node.setAttribute(key, String(value));
  }
  for (const kid of kids.flat(4)) {
    if (kid == null || kid === false || kid === "") continue;
    node.append(typeof kid === "string" ? doc.createTextNode(kid) : kid);
  }
  return node;
}

function div(doc, className, ...kids) {
  const node = doc.createElement("div");
  if (className) node.className = className;
  for (const kid of kids.flat(3)) {
    if (kid == null || kid === false || kid === "") continue;
    node.append(typeof kid === "string" ? doc.createTextNode(kid) : kid);
  }
  return node;
}

const paint = (color) => `var(--nxc-${(Math.abs(color) % 8) + 1})`;

function ticks(min, max, count = 4) {
  const span = max - min;
  if (!finite(span) || span === 0) return [min, max];
  const rough = span / count;
  const step = Math.pow(10, Math.floor(Math.log10(rough)));
  const err = rough / step;
  const mult = err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
  const size = step * mult;
  const out = [];
  for (let v = Math.ceil(min / size) * size; v <= max + size * 0.001; v += size) {
    out.push(Number(v.toFixed(6)));
  }
  return out.length > 1 ? out : [min, max];
}

function smoothPath(points, tension = 0.18) {
  if (!points.length) return "";
  if (points.length < 3) {
    return points.map((p, i) => `${i ? "L" : "M"} ${r(p[0])} ${r(p[1])}`).join(" ");
  }
  let d = `M ${r(points[0][0])} ${r(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) * tension;
    const c1y = p1[1] + (p2[1] - p0[1]) * tension;
    const c2x = p2[0] - (p3[0] - p1[0]) * tension;
    const c2y = p2[1] - (p3[1] - p1[1]) * tension;
    d += ` C ${r(c1x)} ${r(c1y)} ${r(c2x)} ${r(c2y)} ${r(p2[0])} ${r(p2[1])}`;
  }
  return d;
}

function arcPath(cx, cy, r0, r1, a0, a1) {
  const point = (radius, angle) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  const [x0, y0] = point(r1, a0);
  const [x1, y1] = point(r1, a1);
  const [x2, y2] = point(r0, a1);
  const [x3, y3] = point(r0, a0);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const inner = r0 <= 0.5 ? `L ${r(cx)} ${r(cy)}` : `L ${r(x2)} ${r(y2)} A ${r(r0)} ${r(r0)} 0 ${large} 0 ${r(x3)} ${r(y3)}`;
  return `M ${r(x0)} ${r(y0)} A ${r(r1)} ${r(r1)} 0 ${large} 1 ${r(x1)} ${r(y1)} ${inner} Z`;
}

function quantile(sorted, p) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function boxStats(values) {
  const sorted = values.filter(finite).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const q1 = quantile(sorted, 0.25);
  const med = quantile(sorted, 0.5);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const low = sorted[0];
  const high = sorted[sorted.length - 1];
  const whiskerLo = Math.max(low, q1 - 1.5 * iqr);
  const whiskerHi = Math.min(high, q3 + 1.5 * iqr);
  const inside = sorted.filter((v) => v >= whiskerLo && v <= whiskerHi);
  return {
    lo: inside.length ? inside[0] : low,
    hi: inside.length ? inside[inside.length - 1] : high,
    q1, med, q3,
    outliers: sorted.filter((v) => v < whiskerLo || v > whiskerHi).slice(0, 24),
  };
}

function gaussian(values, at, bandwidth) {
  const bw = bandwidth || 1;
  if (!values.length) return 0;
  const sum = values.reduce((acc, v) => acc + Math.exp(-0.5 * ((at - v) / bw) ** 2), 0);
  return sum / (values.length * bw * Math.sqrt(2 * Math.PI));
}

/* ───────────────────────────── chart context ───────────────────────────── */

let seq = 0;
// every module load gets its own token, so markup captured in a saved
// conversation can never share gradient/filter ids with a fresh render
const session = Math.random().toString(36).slice(2, 6);

function makeContext(spec, { doc, width, height, animate }) {
  const prepare = normalizeSpec(spec);
  const uid = `nxc${session}${(seq += 1)}`;
  const root = svg(doc, "svg", {
    viewBox: `0 0 ${width} ${height}`,
    // real pixels as the intrinsic size: if the stylesheet ever fails to load
    // the svg still lays out instead of collapsing to 300×150 or 0
    width: String(Math.round(width)),
    height: String(Math.round(height)),
    role: "img",
    preserveAspectRatio: "xMidYMid meet",
    "aria-label": `${KIND_LABEL[prepare.kind]} chart${spec.title ? `: ${spec.title}` : ""}`,
    class: animate ? "nxc-svg nxc-anim" : "nxc-svg",
  });
  const defs = svg(doc, "defs");
  root.append(defs);
  const plot = svg(doc, "g");
  root.append(plot);
  // charts are rendered at their real on-screen size, so one unit is one pixel;
  // the scale keeps type proportionate between a narrow card and the full panel
  const k = clamp(width / 760, 1, 1.35);
  return {
    doc, spec, root, defs, plot, width, height, animate, uid, gid: 0, k,
    kind: prepare.kind,
    cats: prepare.cats,
    series: prepare.series,
    pointsData: prepare.points,
    candles: prepare.candles,
    tasks: prepare.tasks,
    tree: prepare.tree,
    color: (index) => paint(index),
    accent: paint(0),
  };
}

function gradient(ctx, color, { from = 0.9, to = 0.05, mid = null } = {}) {
  const id = `${ctx.uid}-g${(ctx.gid += 1)}`;
  const node = svg(ctx.doc, "linearGradient", { id, x1: "0", y1: "0", x2: "0", y2: "1" });
  node.append(svg(ctx.doc, "stop", { offset: "0", style: `stop-color:${color};stop-opacity:${from}` }));
  if (mid != null) {
    node.append(svg(ctx.doc, "stop", { offset: "0.55", style: `stop-color:${color};stop-opacity:${mid}` }));
  }
  node.append(svg(ctx.doc, "stop", { offset: "1", style: `stop-color:${color};stop-opacity:${to}` }));
  ctx.defs.append(node);
  return `url(#${id})`;
}

/* charts are plain: a soft drop shadow behind every mark read as neon bloom on
   a dark surface, so no filter is emitted at all. Kept as a function because the
   call sites ask for it by name, and "none" is the honest answer. */
function glow() {
  return "none";
}


function label(ctx, x, y, text, opts = {}) {
  const { anchor = "middle", size = 11, fill = "var(--nxc-ink,rgba(240,246,255,.9))", weight = 540, delay = null, cls = null } = opts;
  const px = r(size * (ctx.k || 1) * 10) / 10;
  const node = svg(ctx.doc, "text", {
    x: r(x), y: r(y), "text-anchor": anchor, ...(cls ? { class: cls } : {}),
    style: `font-size:${px}px;font-weight:${weight};fill:${fill};letter-spacing:.005em;font-variant-numeric:tabular-nums`,
  }, String(text));
  if (delay != null) node.setAttribute("style", `${node.getAttribute("style")};animation-delay:${delay}ms`);
  return node;
}

function tip(ctx, mark, text) {
  if (text) mark.append(svg(ctx.doc, "title", {}, text));
  return mark;
}

/* ───────────────────────────── spec normalising ───────────────────────────── */

function normalizeSpec(spec) {
  const kind = normalizeKind(spec.kind);
  let cats = Array.isArray(spec.categories) ? spec.categories.map((c) => String(c)) : [];
  let series = (Array.isArray(spec.series) ? spec.series : [])
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const values = (Array.isArray(item.values) ? item.values : []).map(Number).filter(finite);
      const name = String(item.name ?? item.label ?? "Series");
      return values.length ? { name, values } : null;
    })
    .filter(Boolean);
  let points = (Array.isArray(spec.points) ? spec.points : [])
    .map((p) => (Array.isArray(p) ? p.map(Number) : null))
    .filter((p) => p && finite(p[0]) && finite(p[1]))
    .map((p) => ({ x: p[0], y: p[1], r: finite(p[2]) ? p[2] : null, label: p[3] != null ? String(p[3]) : "" }));
  let candles = (Array.isArray(spec.candles) ? spec.candles : [])
    .map((c) => {
      if (!c || typeof c !== "object") return null;
      const open = Number(c.open);
      const close = Number(c.close);
      const high = Number(c.high);
      const low = Number(c.low);
      if (![open, close, high, low].every(finite)) return null;
      return { label: String(c.label ?? c.name ?? ""), open, close, high: Math.max(high, open, close), low: Math.min(low, open, close) };
    })
    .filter(Boolean);
  const tasks = (Array.isArray(spec.tasks) ? spec.tasks : [])
    .map((t) => {
      if (!t || typeof t !== "object") return null;
      const name = String(t.name ?? t.label ?? "");
      const start = Number(t.start);
      const end = Number(t.end ?? (finite(start) && finite(Number(t.duration)) ? start + Number(t.duration) : NaN));
      if (!name || !finite(start) || !finite(end)) return null;
      return { name, start, end: Math.max(start, end), lane: t.lane != null ? String(t.lane) : "" };
    })
    .filter(Boolean);
  let tree = (Array.isArray(spec.tree) ? spec.tree : [])
    .map((n) => {
      if (!n || typeof n !== "object") return null;
      const name = String(n.name ?? n.label ?? "");
      const value = Number(n.value);
      if (!name || !finite(value)) return null;
      return { name, value: Math.abs(value), parent: n.parent != null ? String(n.parent) : "", label: String(n.name ?? n.label) };
    })
    .filter(Boolean);

  if (!series.length && points.length) series = [{ name: "Points", values: points.map((p) => p.y) }];
  if (!series.length && candles.length) series = [{ name: "Close", values: candles.map((c) => c.close) }];
  if (!series.length && tree.length) {
    series = [{ name: "Value", values: tree.filter((n) => !n.parent).map((n) => n.value) }];
    if (!cats.length) {
      const roots = tree.filter((n) => !n.parent);
      for (const node of roots) cats.push(node.name);
    }
  }
  if (!series.length) series = [{ name: "Series", values: [0, 0] }];
  if (!cats.length) cats = series[0].values.map((_, i) => String(i + 1));
  return { kind, cats, series, points, candles, tasks, tree };
}

/* ───────────────────────────── frames and axes ───────────────────────────── */

function frame(ctx, { left = 42, right = 16, top = 20, bottom = 32 } = {}) {
  const k = ctx.k || 1;
  const pad = { l: Math.round(left * k), r: Math.round(right * k), t: Math.round(top * (0.9 + 0.1 * k)), b: Math.round(bottom * k) };
  const plotW = ctx.width - pad.l - pad.r;
  const plotH = ctx.height - pad.t - pad.b;
  return {
    pad, plotW, plotH,
    x: (i, n) => pad.l + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW),
    bandX: (i, n) => pad.l + ((i + 0.5) / n) * plotW,
    bandW: (n) => plotW / n,
    y: (v, min, max) => pad.t + plotH - ((v - min) / (max - min || 1)) * plotH,
    base0: (min, max) => pad.t + plotH - ((clamp(0, min, max) - min) / (max - min || 1)) * plotH,
    floor: pad.t + plotH,
  };
}

function xAxis(ctx, fr, cats, { numeric = null, labels = null, band = false } = {}) {
  const n = labels ? labels.length : cats.length;
  if (numeric) {
    const [lo, hi] = numeric;
    for (const t of ticks(lo, hi, 4)) {
      const x = fr.pad.l + ((t - lo) / (hi - lo || 1)) * fr.plotW;
      ctx.plot.append(svg(ctx.doc, "line", {
        x1: r(x), y1: fr.pad.t, x2: r(x), y2: fr.floor,
        style: "stroke:var(--nxw-line,rgba(255,255,255,.14));stroke-width:.6;stroke-dasharray:2 5",
      }));
      ctx.plot.append(label(ctx, x, ctx.height - 8, fmt(t), { size: 10 }));
    }
    return;
  }
  const list = labels || cats;
  const room = Math.max(2, Math.floor(fr.plotW / Math.round(46 * (ctx.k || 1))));
  const skip = Math.max(1, Math.ceil(list.length / room));
  const perLabel = fr.plotW / Math.max(1, Math.ceil(list.length / skip));
  const maxChars = Math.max(4, Math.floor(perLabel / (5.6 * (ctx.k || 1))));
  list.forEach((name, i) => {
    if (i % skip) return;
    const x = band ? fr.bandX(i, list.length) : fr.x(i, list.length);
    ctx.plot.append(label(ctx, x, ctx.height - 8, short(name, maxChars), { size: 10.5 }));
  });
}

function yAxis(ctx, fr, min, max, { right = false } = {}) {
  const zeroInside = min < 0 && max > 0;
  for (const t of ticks(min, max, 4)) {
    const y = fr.y(t, min, max);
    const onZero = Math.abs(t) < 1e-9;
    ctx.plot.append(svg(ctx.doc, "line", {
      x1: right ? fr.pad.l : fr.pad.l, y1: r(y), x2: ctx.width - fr.pad.r, y2: r(y),
      style: onZero && zeroInside
        ? "stroke:var(--nxw-fg,rgba(240,246,255,.9));stroke-opacity:.42;stroke-width:1.2"
        : `stroke:var(--nxc-grid,rgba(255,255,255,.17));stroke-width:1;stroke-dasharray:3 6`,
    }));
    ctx.plot.append(label(ctx, fr.pad.l - 7, y + 3.6, fmt(t), { anchor: "end", size: 10.5 }));
  }
}

function valueDomain(series, { zero = true } = {}) {
  const all = series.flatMap((s) => s.values);
  let min = Math.min(...all);
  let max = Math.max(...all);
  if (zero && min > 0) min = 0;
  if (zero && max < 0) max = 0;
  if (min === max) max = min + 1;
  return { min, max };
}

function niceDomain(min, max) {
  if (min === max) return { min: min - 1, max: max + 1 };
  const pad = (max - min) * 0.08;
  return { min: min - pad, max: max + pad };
}

/* ───────────────────────────── the renderers ───────────────────────────── */

function drawLine(ctx, { area = false } = {}) {
  const { cats, series } = ctx;
  const n = Math.max(cats.length, ...series.map((s) => s.values.length));
  const { min, max } = valueDomain(series);
  const fr = frame(ctx, { left: 44, right: 18 });
  yAxis(ctx, fr, min, max);
  xAxis(ctx, fr, cats);
  series.forEach((item, si) => {
    const color = ctx.color(si);
    const pts = item.values.map((v, i) => [fr.x(i, n), fr.y(v, min, max)]);
    if (!pts.length) return;
    const base = fr.base0(min, max);
    if (area) {
      const d = `${smoothPath(pts)} L ${r(pts[pts.length - 1][0])} ${r(base)} L ${r(pts[0][0])} ${r(base)} Z`;
      ctx.plot.append(svg(ctx.doc, "path", {
        d, class: "nxc-area",
        style: `fill:${gradient(ctx, color, { from: 0.3, to: 0.02 })};stroke:none`,
      }));
    }
    ctx.plot.append(svg(ctx.doc, "path", {
      d: smoothPath(pts), pathLength: "1", class: "nxc-line",
      style: `fill:none;stroke:${color};stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;filter:${glow(ctx, color, 3.4, 0.55)};animation-delay:${si * 60}ms`,
    }));
    pts.forEach((p, i) => {
      const dot = svg(ctx.doc, "circle", {
        cx: r(p[0]), cy: r(p[1]), r: 3, class: "nxc-pt",
        style: `fill:${color};stroke:var(--nxc-glass);stroke-width:1.1;animation-delay:${si * 60 + i * 26}ms`,
      });
      ctx.plot.append(tip(ctx, dot, `${cats[i] ?? i + 1} · ${item.name}: ${fmt(item.values[i])}`));
    });
  });
}

function drawBar(ctx, { stacked = false } = {}) {
  const { cats } = ctx;
  const series = ctx.series;
  const n = Math.max(cats.length, ...series.map((s) => s.values.length));
  const totals = cats.map((_, i) => (stacked
    ? series.reduce((acc, s) => acc + Math.max(0, s.values[i] ?? 0), 0)
    : Math.max(...series.map((s) => s.values[i] ?? 0), 0)));
  const mins = cats.map((_, i) => (stacked ? 0 : Math.min(...series.map((s) => s.values[i] ?? 0), 0)));
  const min = Math.min(0, ...mins);
  const max = Math.max(1, ...totals);
  const fr = frame(ctx, { left: 44, right: 18 });
  yAxis(ctx, fr, min, max);
  xAxis(ctx, fr, cats.slice(0, n), { band: true });
  const band = fr.bandW(n);
  const groupW = stacked ? band * 0.56 : band * 0.66;
  const barW = stacked ? groupW : Math.max(3, groupW / series.length);
  if (stacked) {
    cats.slice(0, n).forEach((_, i) => {
      let acc = 0;
      series.forEach((item, si) => {
        const value = item.values[i] ?? 0;
        if (value === 0) return;
        const y0 = fr.y(acc, min, max);
        const y1 = fr.y(acc + value, min, max);
        const color = ctx.color(si);
        const bar = svg(ctx.doc, "rect", {
          x: r(fr.bandX(i, n) - groupW / 2), y: r(Math.min(y0, y1)),
          width: r(groupW), height: r(Math.abs(y0 - y1)),
          rx: 3, class: "nxc-bar",
          style: `fill:${color};fill-opacity:.9;stroke:var(--nxc-glass);stroke-width:.9;animation-delay:${i * 30 + si * 40}ms`,
        });
        ctx.plot.append(tip(ctx, bar, `${cats[i]} · ${item.name}: ${fmt(value)}`));
        acc += value;
      });
      if (n <= 12) {
        ctx.plot.append(label(ctx, fr.bandX(i, n), fr.y(acc, min, max) - 7, fmt(acc), {
          size: 10.5, weight: 640, cls: "nxc-val", delay: `${i * 30}ms`,
        }));
      }
    });
    return;
  }
  cats.slice(0, n).forEach((_, i) => {
    series.forEach((item, si) => {
      const value = item.values[i] ?? 0;
      const zero = fr.y(0, min, max);
      const top = fr.y(value, min, max);
      const color = ctx.color(si);
      const x = fr.bandX(i, n) - groupW / 2 + si * barW + (barW < 6 ? 0 : barW * 0.08);
      const bar = svg(ctx.doc, "rect", {
        x: r(x), y: r(Math.min(zero, top)), width: r(Math.max(2, barW * 0.84)),
        height: r(Math.max(1, Math.abs(zero - top))), rx: Math.min(4, barW * 0.28),
        class: "nxc-bar",
        style: `fill:${color};fill-opacity:.9;stroke:var(--nxc-glass);stroke-width:.9;animation-delay:${i * 26 + si * 40}ms`,
      });
      ctx.plot.append(tip(ctx, bar, `${cats[i]} · ${item.name}: ${fmt(value)}`));
      const showValue = barW * 0.84 >= 14 && n * series.length <= 30;
      if (showValue && value !== 0) {
        ctx.plot.append(label(ctx, x + barW * 0.42, value >= 0 ? top - 6 : top + 13, fmt(value), {
          size: 9.6, weight: 640, cls: "nxc-val", delay: `${i * 26 + si * 40 + 140}ms`,
        }));
      }
    });
  });
}

/* Horizontal bars: the shape for long category names (companies, pages, people,
   error messages) and for a ranking, where the eye wants the list read top-down
   at its real width. Rows are sorted longest first so the ranking is the
   picture, the label is trimmed to the gutter with the whole string in the
   tooltip, and several series become a stacked bar per row. */
function drawHBar(ctx) {
  const series = ctx.series;
  const k = ctx.k || 1;
  const rows = ctx.cats.map((name, i) => ({
    name: String(name == null ? i + 1 : name),
    i,
    values: series.map((item) => (Number.isFinite(item.values[i]) ? item.values[i] : 0)),
  }));
  const total = (row) => row.values.reduce((sum, v) => sum + v, 0);
  const stacked = series.length > 1;
  rows.sort((a, b) => (stacked ? total(b) - total(a) : b.values[0] - a.values[0]) || a.i - b.i);
  const longest = rows.reduce((n, row) => Math.max(n, row.name.length), 0);
  const gutter = clamp(Math.round(longest * 5.7 * k), Math.round(64 * k), Math.round(ctx.width * 0.44));
  const fr = frame(ctx, { left: gutter, right: Math.round(30 * k), top: 12, bottom: 28 });
  const max = Math.max(1, ...rows.map((row) => (stacked ? total(row) : row.values[0])));
  const min = Math.min(0, ...rows.flatMap((row) => (stacked ? [0] : row.values)));
  const span = max - min || 1;
  for (const t of ticks(min, max, 4)) {
    const x = fr.pad.l + ((t - min) / span) * fr.plotW;
    ctx.plot.append(svg(ctx.doc, "line", {
      x1: r(x), y1: fr.pad.t, x2: r(x), y2: fr.floor,
      style: `stroke:var(--nxc-grid,rgba(255,255,255,.17));stroke-width:1;stroke-dasharray:3 6`,
    }));
    ctx.plot.append(label(ctx, x, ctx.height - 9, fmt(t), { size: 10.5 }));
  }
  const rowH = fr.plotH / Math.max(1, rows.length);
  const barH = Math.max(3, Math.min(rowH * (stacked ? 0.6 : 0.56), 22 * k));
  const zeroX = fr.pad.l + ((0 - min) / span) * fr.plotW;
  const chars = Math.max(4, Math.floor((gutter - 10) / (5.7 * k)));
  rows.forEach((row, pos) => {
    const y = fr.pad.t + rowH * (pos + 0.5);
    ctx.plot.append(label(ctx, fr.pad.l - 8, y + 3.6, short(row.name, chars), { anchor: "end", size: 10.5 }));
    if (stacked) {
      let acc = 0;
      row.values.forEach((value, si) => {
        if (!value) return;
        const x0 = fr.pad.l + ((acc - min) / span) * fr.plotW;
        const x1 = fr.pad.l + ((acc + value - min) / span) * fr.plotW;
        const colour = ctx.color(si);
        const bar = svg(ctx.doc, "rect", {
          x: r(Math.min(x0, x1)), y: r(y - barH / 2), width: r(Math.max(1, Math.abs(x1 - x0))),
          height: r(barH), rx: 2.5, class: "nxc-bar",
          style: `fill:${colour};fill-opacity:.9;stroke:var(--nxc-glass);stroke-width:.8;animation-delay:${pos * 26 + si * 34}ms`,
        });
        ctx.plot.append(tip(ctx, bar, `${row.name} · ${series[si].name}: ${fmt(value)}`));
        acc += value;
      });
      const endX = fr.pad.l + ((acc - min) / span) * fr.plotW;
      if (gutter + fr.plotW - endX > 30 * k) {
        ctx.plot.append(label(ctx, endX + 6, y + 3.6, fmt(acc), { size: 9.6, weight: 620, cls: "nxc-val", delay: `${pos * 26 + 120}ms` }));
      }
      return;
    }
    const value = row.values[0];
    const x = fr.pad.l + ((value - min) / span) * fr.plotW;
    const left = Math.min(zeroX, x);
    const bar = svg(ctx.doc, "rect", {
      x: r(left), y: r(y - barH / 2), width: r(Math.max(1.5, Math.abs(x - zeroX))),
      height: r(barH), rx: 2.5, class: "nxc-bar",
      style: `fill:${ctx.color(0)};fill-opacity:.9;stroke:var(--nxc-glass);stroke-width:.8;animation-delay:${pos * 26}ms`,
    });
    ctx.plot.append(tip(ctx, bar, `${row.name} · ${series[0].name}: ${fmt(value)}`));
    if (Math.abs(x - zeroX) > 34 * k) {
      ctx.plot.append(label(ctx, value >= 0 ? x + 6 : x - 6, y + 3.6, fmt(value), {
        anchor: value >= 0 ? "start" : "end", size: 9.8, weight: 620, cls: "nxc-val", delay: `${pos * 26 + 120}ms`,
      }));
    }
  });
}

function drawPie(ctx, { donut = false } = {}) {
  const item = ctx.series[0];
  const values = item.values.slice(0, 12);
  const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
  const cx = ctx.width / 2;
  const cy = ctx.height / 2 + 2;
  const radius = Math.min(ctx.width, ctx.height) * 0.36;
  const inner = donut ? radius * 0.58 : 0;
  let angle = -Math.PI / 2;
  const ring = svg(ctx.doc, "circle", {
    cx: r(cx), cy: r(cy), r: r(radius + 1), style: "fill:none;stroke:var(--nxc-glass);stroke-width:1",
  });
  ctx.plot.append(ring);
  values.forEach((value, i) => {
    const slice = (Math.max(0, value) / total) * Math.PI * 2;
    const color = ctx.color(i);
    const path = svg(ctx.doc, "path", {
      d: arcPath(cx, cy, inner, radius, angle, angle + Math.max(slice, 0.004)),
      class: "nxc-slice",
      style: `fill:${color};fill-opacity:.82;stroke:var(--nxc-core);stroke-width:1;filter:${glow(ctx, color, 5, 0.34)};animation-delay:${i * 55}ms`,
    });
    ctx.plot.append(tip(ctx, path, `${ctx.cats[i] ?? i + 1}: ${fmt(value)} (${Math.round((value / total) * 100)}%)`));
    // a slice that has room says its own share, so the picture needs no legend
    const pct = Math.round((value / total) * 100);
    if (slice > Math.PI * 2 * 0.055 && pct > 0) {
      const mid = angle + slice / 2;
      const lr = donut ? (inner + radius) / 2 : radius * 0.62;
      ctx.plot.append(label(ctx, cx + Math.cos(mid) * lr, cy + Math.sin(mid) * lr + 3.6, `${pct}%`, {
        size: 11, weight: 650, fill: "rgba(7,11,15,.86)", cls: "nxc-val", delay: `${i * 55 + 120}ms`,
      }));
    }
    angle += slice;
  });
  if (donut) {
    ctx.plot.append(label(ctx, cx, cy - 4, fmt(total), { size: 17, weight: 620, fill: "var(--nxw-fg,#eef0f3)" }));
    ctx.plot.append(label(ctx, cx, cy + 12, "total", { size: 10, fill: "var(--nxw-fg2,rgba(232,236,244,.72))" }));
  }
}

function drawHistogram(ctx) {
  let bins;
  let labels;
  let counts;
  if (ctx.cats.length >= 3 && ctx.series.length === 1) {
    labels = ctx.cats;
    counts = ctx.series[0].values;
  } else {
    const samples = ctx.series.flatMap((s) => s.values);
    const lo = Math.min(...samples);
    const hi = Math.max(...samples);
    const count = clamp(Math.round(Math.sqrt(samples.length)) + 1, 4, 12);
    const step = (hi - lo) / count || 1;
    bins = Array.from({ length: count }, (_, i) => ({ from: lo + i * step, to: lo + (i + 1) * step, n: 0 }));
    for (const v of samples) bins[clamp(Math.floor((v - lo) / step), 0, count - 1)].n += 1;
    labels = bins.map((b) => fmt(b.from));
    counts = bins.map((b) => b.n);
  }
  const max = Math.max(1, ...counts);
  const fr = frame(ctx, { left: 42, right: 18 });
  yAxis(ctx, fr, 0, max);
  xAxis(ctx, fr, labels, { band: true });
  const band = fr.bandW(labels.length);
  const color = ctx.color(0);
  counts.forEach((value, i) => {
    const top = fr.y(value, 0, max);
    const bar = svg(ctx.doc, "rect", {
      x: r(fr.pad.l + band * i + 0.6), y: r(top),
      width: r(Math.max(1, band - 1.2)), height: r(fr.floor - top),
      rx: 2.5, class: "nxc-bar",
      style: `fill:${gradient(ctx, color, { from: 0.8, to: 0.22 })};stroke:var(--nxc-glass);stroke-width:.7;animation-delay:${i * 24}ms`,
    });
    ctx.plot.append(tip(ctx, bar, `${labels[i]}: ${value}`));
  });
  const curve = counts.map((value, i) => [fr.pad.l + band * (i + 0.5), fr.y(value, 0, max)]);
  ctx.plot.append(svg(ctx.doc, "path", {
    d: smoothPath(curve, 0.22), pathLength: "1", class: "nxc-line",
    style: `fill:none;stroke:${ctx.color(1)};stroke-width:1.8;opacity:.9;filter:${glow(ctx, ctx.color(1), 3, 0.4)}`,
  }));
}

function drawScatter(ctx, { bubble = false } = {}) {
  let pts;
  let xLo;
  let xHi;
  if (ctx.pointsData.length) {
    pts = ctx.pointsData.map((p) => ({ ...p }));
    xLo = Math.min(...pts.map((p) => p.x));
    xHi = Math.max(...pts.map((p) => p.x));
  } else {
    const values = ctx.series[0].values;
    pts = values.map((v, i) => ({ x: i + 1, y: v, r: null, label: "" }));
    xLo = 1;
    xHi = Math.max(2, values.length);
  }
  const ys = pts.map((p) => p.y);
  const { min, max } = niceDomain(Math.min(0, ...ys), Math.max(...ys, 1));
  const fr = frame(ctx, { left: 44, right: 18 });
  yAxis(ctx, fr, min, max);
  xAxis(ctx, fr, [], { numeric: [xLo, xHi] });
  const sizeMax = bubble ? Math.max(...pts.map((p) => p.r || 0), 1) : 1;
  pts.forEach((p, i) => {
    const x = fr.pad.l + ((p.x - xLo) / (xHi - xLo || 1)) * fr.plotW;
    const y = fr.y(p.y, min, max);
    const radius = bubble ? clamp(4 + Math.sqrt((p.r || 0) / sizeMax) * 12, 4, 22) : 3.4;
    const color = ctx.color(i % 8);
    const dot = svg(ctx.doc, "circle", {
      cx: r(x), cy: r(y), r: radius, class: "nxc-pt",
      style: `fill:${color};fill-opacity:${bubble ? 0.5 : 0.85};stroke:var(--nxc-glass);stroke-width:1;filter:${glow(ctx, color, 4, 0.45)};animation-delay:${i * 14}ms`,
    });
    ctx.plot.append(tip(ctx, dot, `${p.label ? `${p.label} · ` : ""}x ${fmt(p.x)} · y ${fmt(p.y)}${bubble && p.r ? ` · size ${fmt(p.r)}` : ""}`));
  });
}

function drawBox(ctx) {
  const stats = ctx.series.map((s) => ({ name: s.name, stats: boxStats(s.values) })).filter((s) => s.stats);
  const all = stats.flatMap((s) => [s.stats.lo, s.stats.hi, ...s.stats.outliers]);
  const { min, max } = niceDomain(Math.min(...all), Math.max(...all));
  const fr = frame(ctx, { left: 44, right: 18 });
  yAxis(ctx, fr, min, max);
  const n = stats.length;
  const band = fr.bandW(n);
  const w = Math.min(46, band * 0.5);
  stats.forEach((item, si) => {
    const { lo, hi, q1, med, q3, outliers } = item.stats;
    const cx = fr.bandX(si, n);
    const color = ctx.color(si);
    ctx.plot.append(svg(ctx.doc, "line", {
      x1: r(cx), y1: r(fr.y(hi, min, max)), x2: r(cx), y2: r(fr.y(lo, min, max)),
      style: `stroke:${color};stroke-width:1.4;opacity:.85`,
    }));
    [hi, lo].forEach((v) => ctx.plot.append(svg(ctx.doc, "line", {
      x1: r(cx - w * 0.28), y1: r(fr.y(v, min, max)), x2: r(cx + w * 0.28), y2: r(fr.y(v, min, max)),
      style: `stroke:${color};stroke-width:1.4;opacity:.85`,
    })));
    const box = svg(ctx.doc, "rect", {
      x: r(cx - w / 2), y: r(fr.y(q3, min, max)), width: r(w), height: r(Math.max(2, fr.y(q1, min, max) - fr.y(q3, min, max))),
      rx: 6, class: "nxc-bar",
      style: `fill:${gradient(ctx, color, { from: 0.62, to: 0.2 })};stroke:${color};stroke-width:1;filter:${glow(ctx, color, 5, 0.3)}`,
    });
    ctx.plot.append(tip(ctx, box, `${item.name} · Q1 ${fmt(q1)} · median ${fmt(med)} · Q3 ${fmt(q3)} · n=${item.stats.outliers.length ? "with outliers" : "clean"}`));
    ctx.plot.append(svg(ctx.doc, "line", {
      x1: r(cx - w / 2), y1: r(fr.y(med, min, max)), x2: r(cx + w / 2), y2: r(fr.y(med, min, max)),
      style: "stroke:var(--nxc-core);stroke-width:2;stroke-linecap:round",
    }));
    outliers.forEach((v) => ctx.plot.append(svg(ctx.doc, "circle", {
      cx: r(cx), cy: r(fr.y(v, min, max)), r: 2.4, class: "nxc-pt",
      style: `fill:${color};fill-opacity:.55;stroke:var(--nxc-glass);stroke-width:.8`,
    })));
    ctx.plot.append(label(ctx, cx, ctx.height - 8, short(item.name, 12), { size: 9 }));
  });
}

function drawViolin(ctx) {
  const groups = ctx.series.map((s) => ({ name: s.name, values: s.values, stats: boxStats(s.values) })).filter((g) => g.stats);
  const all = groups.flatMap((g) => [g.stats.lo, g.stats.hi]);
  const { min, max } = niceDomain(Math.min(...all), Math.max(...all));
  const fr = frame(ctx, { left: 44, right: 18 });
  yAxis(ctx, fr, min, max);
  const n = groups.length;
  const band = fr.bandW(n);
  const halfW = Math.min(52, band * 0.42);
  const steps = 26;
  groups.forEach((group, gi) => {
    const cx = fr.bandX(gi, n);
    const color = ctx.color(gi);
    const sorted = group.values.slice().sort((a, b) => a - b);
    const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const sd = Math.sqrt(sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, sorted.length - 1)) || 1;
    const bw = Math.max(1.06 * sd * Math.pow(sorted.length, -0.2), (max - min) / 60);
    const samples = Array.from({ length: steps }, (_, i) => min + ((max - min) / (steps - 1)) * i);
    const density = samples.map((v) => gaussian(sorted, v, bw));
    const peak = Math.max(...density, 1e-6);
    const left = samples.map((v, i) => [cx - (density[i] / peak) * halfW, fr.y(v, min, max)]);
    const right = samples.map((v, i) => [cx + (density[i] / peak) * halfW, fr.y(v, min, max)]).reverse();
    const d = `${smoothPath(left, 0.16)} L ${r(right[0][0])} ${r(right[0][1])} ${smoothPath(right, 0.16).replace(/^M/, "L")} Z`;
    const shape = svg(ctx.doc, "path", {
      d, class: "nxc-area",
      style: `fill:${color};fill-opacity:.3;stroke:${color};stroke-width:1.2;filter:${glow(ctx, color, 5, 0.34)}`,
    });
    ctx.plot.append(tip(ctx, shape, `${group.name} · median ${fmt(group.stats.med)} · ${fmt(group.stats.lo)}–${fmt(group.stats.hi)}`));
    [group.stats.q1, group.stats.med, group.stats.q3].forEach((v, i) => ctx.plot.append(svg(ctx.doc, "line", {
      x1: r(cx - halfW * 0.3), y1: r(fr.y(v, min, max)), x2: r(cx + halfW * 0.3), y2: r(fr.y(v, min, max)),
      style: `stroke:var(--nxc-core);stroke-width:${i === 1 ? 2 : 1};opacity:${i === 1 ? 0.95 : 0.6};stroke-linecap:round`,
    })));
    ctx.plot.append(label(ctx, cx, ctx.height - 8, short(group.name, 12), { size: 9 }));
  });
}

function drawHeatmap(ctx) {
  const rows = ctx.series.slice(0, 8);
  const cats = ctx.cats.slice(0, 14);
  const values = rows.flatMap((s) => s.values);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const fr = frame(ctx, { left: 56, right: 16, top: 16, bottom: 26 });
  const cellW = fr.plotW / cats.length;
  const cellH = fr.plotH / rows.length;
  rows.forEach((row, ri) => {
    cats.forEach((name, ci) => {
      const value = row.values[ci];
      const t = finite(value) ? (value - lo) / (hi - lo || 1) : 0;
      const cell = svg(ctx.doc, "rect", {
        x: r(fr.pad.l + cellW * ci + 1.2), y: r(fr.pad.t + cellH * ri + 1.2),
        width: r(Math.max(2, cellW - 2.4)), height: r(Math.max(2, cellH - 2.4)),
        rx: Math.min(6, cellW * 0.18), class: "nxc-cell",
        style: `fill:color-mix(in srgb,var(--nxc-1) ${Math.round(16 + t * 84)}%,var(--nxc-3));fill-opacity:${(0.46 + t * 0.46).toFixed(2)};stroke:var(--nxc-glass);stroke-width:.6;animation-delay:${(ri * cats.length + ci) * 8}ms`,
      });
      ctx.plot.append(tip(ctx, cell, `${row.name} · ${name}: ${fmt(value)}`));
      if (cats.length * rows.length <= 60 && cellW > 30 && cellH > 18) {
        ctx.plot.append(label(ctx, fr.pad.l + cellW * (ci + 0.5), fr.pad.t + cellH * (ri + 0.5) + 3, fmt(value), { size: 8.4 }));
      }
    });
    ctx.plot.append(label(ctx, fr.pad.l - 7, fr.pad.t + cellH * (ri + 0.5) + 3, short(row.name, 9), { anchor: "end", size: 9 }));
  });
  const skip = Math.max(1, Math.ceil(cats.length / 10));
  cats.forEach((name, ci) => {
    if (ci % skip) return;
    ctx.plot.append(label(ctx, fr.pad.l + cellW * (ci + 0.5), ctx.height - 8, short(name, 9), { size: 8.8 }));
  });
}

function drawRadar(ctx) {
  const cats = ctx.cats.slice(0, 12);
  const series = ctx.series.map((s) => ({ name: s.name, values: cats.map((_, i) => Math.max(0, s.values[i] ?? 0)) }));
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const cx = ctx.width / 2;
  const cy = ctx.height / 2 + 2;
  const radius = Math.min(ctx.width, ctx.height) * 0.33;
  const angleOf = (i) => -Math.PI / 2 + (i / cats.length) * Math.PI * 2;
  for (let ring = 1; ring <= 4; ring += 1) {
    const rad = (radius * ring) / 4;
    ctx.plot.append(svg(ctx.doc, "circle", {
      cx: r(cx), cy: r(cy), r: r(rad), style: "fill:none;stroke:var(--nxw-line,rgba(255,255,255,.14));stroke-width:.7;stroke-dasharray:2 4",
    }));
  }
  cats.forEach((name, i) => {
    const a = angleOf(i);
    ctx.plot.append(svg(ctx.doc, "line", {
      x1: r(cx), y1: r(cy), x2: r(cx + Math.cos(a) * radius), y2: r(cy + Math.sin(a) * radius),
      style: "stroke:var(--nxw-line,rgba(255,255,255,.14));stroke-width:.7",
    }));
    ctx.plot.append(label(ctx, cx + Math.cos(a) * (radius + 11), cy + Math.sin(a) * (radius + 11) + 3, short(name, 8), { size: 8.8 }));
  });
  series.forEach((item, si) => {
    const color = ctx.color(si);
    const pts = item.values.map((v, i) => {
      const a = angleOf(i);
      const rad = (v / max) * radius;
      return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
    });
    const shape = svg(ctx.doc, "path", {
      d: `${pts.map((p, i) => `${i ? "L" : "M"} ${r(p[0])} ${r(p[1])}`).join(" ")} Z`,
      class: "nxc-slice",
      style: `fill:${color};fill-opacity:.2;stroke:${color};stroke-width:1.8;stroke-linejoin:round;filter:${glow(ctx, color, 4, 0.4)};animation-delay:${si * 90}ms`,
    });
    ctx.plot.append(tip(ctx, shape, `${item.name}: ${item.values.map((v, i) => `${cats[i]} ${fmt(v)}`).join(", ")}`));
  });
}

function drawWaterfall(ctx) {
  const item = ctx.series[0];
  const cats = ctx.cats.slice(0, item.values.length);
  const deltas = item.values.slice(0, cats.length);
  let running = 0;
  const steps = deltas.map((d) => {
    const from = running;
    running += d;
    return { from, to: running, delta: d };
  });
  const totalFrom = 0;
  const totalTo = running;
  const values = [...steps.flatMap((s) => [s.from, s.to]), 0, totalTo];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const fr = frame(ctx, { left: 44, right: 18 });
  yAxis(ctx, fr, min, max);
  const slots = cats.length + 1;
  const band = fr.bandW(slots);
  const w = band * 0.56;
  steps.forEach((step, i) => {
    const color = step.delta >= 0 ? ctx.color(1) : ctx.color(3);
    const y0 = fr.y(step.from, min, max);
    const y1 = fr.y(step.to, min, max);
    const bar = svg(ctx.doc, "rect", {
      x: r(fr.pad.l + band * i + (band - w) / 2), y: r(Math.min(y0, y1)),
      width: r(w), height: r(Math.max(2, Math.abs(y0 - y1))), rx: 4, class: "nxc-bar",
      style: `fill:${gradient(ctx, color, { from: 0.9, to: 0.25 })};stroke:var(--nxc-glass);stroke-width:.8;animation-delay:${i * 40}ms`,
    });
    ctx.plot.append(tip(ctx, bar, `${cats[i]}: ${step.delta >= 0 ? "+" : ""}${fmt(step.delta)} → ${fmt(step.to)}`));
    ctx.plot.append(label(ctx, fr.pad.l + band * (i + 0.5), ctx.height - 8, short(cats[i], 9), { size: 8.8 }));
    if (i < steps.length - 1) {
      ctx.plot.append(svg(ctx.doc, "line", {
        x1: r(fr.pad.l + band * i + (band + w) / 2), y1: r(y1),
        x2: r(fr.pad.l + band * (i + 1) + (band - w) / 2), y2: r(y1),
        style: "stroke:var(--nxc-glass);stroke-width:.8;stroke-dasharray:3 3",
      }));
    }
  });
  const color = ctx.color(0);
  const yTop = fr.y(totalTo, min, max);
  const yZero = fr.y(totalFrom, min, max);
  const total = svg(ctx.doc, "rect", {
    x: r(fr.pad.l + band * (steps.length) + (band - w) / 2), y: r(Math.min(yTop, yZero)),
    width: r(w), height: r(Math.max(2, Math.abs(yTop - yZero))), rx: 4, class: "nxc-bar",
    style: `fill:${gradient(ctx, color, { from: 0.95, to: 0.3 })};stroke:var(--nxc-glass);stroke-width:1;animation-delay:${steps.length * 40}ms`,
  });
  ctx.plot.append(tip(ctx, total, `Total: ${fmt(totalTo)}`));
  ctx.plot.append(label(ctx, fr.pad.l + band * (steps.length + 0.5), ctx.height - 8, "Total", { size: 8.8 }));
}

function drawFunnel(ctx) {
  const item = ctx.series[0];
  const cats = ctx.cats.slice(0, item.values.length);
  const values = item.values.slice(0, cats.length).map((v) => Math.max(0, v));
  const max = Math.max(...values, 1);
  const top = 16;
  const bottom = ctx.height - 20;
  const cx = ctx.width / 2;
  const maxHalf = ctx.width * 0.28;
  const gap = 4;
  const stepH = (bottom - top) / values.length;
  values.forEach((value, i) => {
    const half = (value / max) * maxHalf;
    const halfNext = Math.max(5, ((values[i + 1] ?? value * 0.7) / max) * maxHalf);
    const y0 = top + i * stepH;
    const y1 = y0 + stepH - gap;
    const color = ctx.color(i);
    const shape = svg(ctx.doc, "path", {
      d: `M ${r(cx - half)} ${r(y0)} L ${r(cx + half)} ${r(y0)} L ${r(cx + halfNext)} ${r(y1)} L ${r(cx - halfNext)} ${r(y1)} Z`,
      class: "nxc-slice",
      style: `fill:${color};fill-opacity:.62;stroke:var(--nxc-core);stroke-width:1;filter:${glow(ctx, color, 6, 0.3)};animation-delay:${i * 55}ms`,
    });
    ctx.plot.append(tip(ctx, shape, `${cats[i]}: ${fmt(value)}${i ? ` · ${Math.round((value / (values[0] || 1)) * 100)}% of top` : ""}`));
    const pct = i ? `${Math.round((value / (values[0] || 1)) * 100)}%` : "100%";
    const mid = (y0 + y1) / 2 + 3;
    ctx.plot.append(label(ctx, 4, mid, short(cats[i], 12), { anchor: "start", size: 9, fill: "var(--nxw-fg,#eef0f3)", weight: 540 }));
    ctx.plot.append(label(ctx, ctx.width - 4, mid, `${fmt(value)} · ${pct}`, { anchor: "end", size: 9 }));
  });
}

function drawGantt(ctx) {
  const tasks = ctx.tasks.length
    ? ctx.tasks.slice(0, 12)
    : ctx.cats.slice(0, 12).map((name, i) => ({
      name,
      start: ctx.series[0]?.values[i] ?? i,
      end: (ctx.series[0]?.values[i] ?? i) + (ctx.series[1]?.values[i] ?? 1),
    }));
  const lo = Math.min(...tasks.map((t) => t.start));
  const hi = Math.max(...tasks.map((t) => t.end), lo + 1);
  const fr = frame(ctx, { left: 78, right: 18, top: 16, bottom: 26 });
  const rowH = Math.min(32, fr.plotH / tasks.length);
  const top = fr.pad.t + Math.max(0, (fr.plotH - rowH * tasks.length) / 2);
  tasks.forEach((_, i) => {
    if (i % 2) return;
    ctx.plot.append(svg(ctx.doc, "rect", {
      x: 0, y: r(top + rowH * i), width: ctx.width, height: r(rowH),
      style: "fill:var(--nxw-fg,#eef0f3);fill-opacity:.025",
    }));
  });
  const axisBottom = Math.min(ctx.height - 6, top + rowH * tasks.length + 15);
  for (const t of ticks(lo, hi, 4)) {
    const x = fr.pad.l + ((t - lo) / (hi - lo || 1)) * fr.plotW;
    ctx.plot.append(svg(ctx.doc, "line", {
      x1: r(x), y1: r(top - 4), x2: r(x), y2: r(top + rowH * tasks.length + 2),
      style: "stroke:var(--nxw-line,rgba(255,255,255,.14));stroke-width:.6;stroke-dasharray:2 5",
    }));
    ctx.plot.append(label(ctx, x, axisBottom, fmt(t), { size: 9 }));
  }
  tasks.forEach((task, i) => {
    const y = top + rowH * i + rowH / 2;
    const x0 = fr.pad.l + ((task.start - lo) / (hi - lo || 1)) * fr.plotW;
    const x1 = fr.pad.l + ((task.end - lo) / (hi - lo || 1)) * fr.plotW;
    const color = ctx.color(i % 8);
    const bar = svg(ctx.doc, "rect", {
      x: r(x0), y: r(y - 6), width: r(Math.max(4, x1 - x0)), height: 12, rx: 6, class: "nxc-side",
      style: `fill:${gradient(ctx, color, { from: 1, to: 0.9 })};stroke:var(--nxc-glass);stroke-width:.8;animation-delay:${i * 45}ms`,
    });
    ctx.plot.append(tip(ctx, bar, `${task.name}: ${fmt(task.start)} → ${fmt(task.end)}`));
    ctx.plot.append(label(ctx, fr.pad.l - 8, y + 3, short(task.name, 13), { anchor: "end", size: 9 }));
    if (x1 - x0 > 58) {
      ctx.plot.append(label(ctx, x1 - 6, y + 3, `${fmt(task.end - task.start)}`, { anchor: "end", size: 8.4 }));
    }
  });
}

function buildTree(ctx) {
  if (ctx.tree.length) {
    const roots = ctx.tree.filter((n) => !n.parent);
    const byParent = new Map();
    for (const node of ctx.tree) {
      if (!node.parent) continue;
      if (!byParent.has(node.parent)) byParent.set(node.parent, []);
      byParent.get(node.parent).push(node);
    }
    return roots.map((root) => ({
      name: root.name,
      value: Math.max(root.value, (byParent.get(root.name) || []).reduce((a, b) => a + b.value, 0)),
      children: (byParent.get(root.name) || []).slice(0, 8),
    }));
  }
  return ctx.cats.slice(0, 10).map((name, i) => ({
    name,
    value: Math.max(0, ctx.series[0]?.values[i] ?? 0),
    children: [],
  }));
}

function drawTreemap(ctx) {
  const roots = buildTree(ctx).filter((n) => n.value > 0);
  if (!roots.length) return;
  const rect = { x: 10, y: 12, w: ctx.width - 20, h: ctx.height - 26 };
  const cells = [];
  const slice = (items, box, depth, parentName = "") => {
    const total = items.reduce((a, b) => a + b.value, 0) || 1;
    const horizontal = box.w >= box.h;
    let cursor = horizontal ? box.x : box.y;
    items.forEach((item) => {
      const frac = item.value / total;
      const cell = horizontal
        ? { x: cursor, y: box.y, w: box.w * frac, h: box.h }
        : { x: box.x, y: cursor, w: box.w, h: box.h * frac };
      cells.push({ ...item, rect: cell, depth, parentName: depth ? parentName : "" });
      if (depth === 0 && item.children?.length) {
        const inner = { x: cell.x + 2, y: cell.y + 17, w: cell.w - 4, h: cell.h - 21 };
        if (inner.w > 12 && inner.h > 12) slice(item.children.slice(0, 8), inner, 1, item.name);
      }
      cursor += horizontal ? cell.w : cell.h;
    });
  };
  slice(roots, rect, 0);
  cells.forEach((cell, i) => {
    const color = ctx.color((cell.depth ? i + 2 : i) % 8);
    const inset = cell.depth ? 2 : 3;
    const shape = svg(ctx.doc, "rect", {
      x: r(cell.rect.x + inset), y: r(cell.rect.y + inset),
      width: r(Math.max(2, cell.rect.w - inset * 2)), height: r(Math.max(2, cell.rect.h - inset * 2)),
      rx: cell.depth ? 5 : 8, class: "nxc-bar",
      style: `fill:${color};fill-opacity:${cell.depth ? 0.26 : 0.5};stroke:var(--nxc-glass);stroke-width:.9;filter:${glow(ctx, color, 5, 0.24)};animation-delay:${i * 16}ms`,
    });
    ctx.plot.append(tip(ctx, shape, `${cell.name}: ${fmt(cell.value)}`));
    const hasChildren = cells.some((other) => other.parentName === cell.name);
    if (cell.depth === 0 && hasChildren) {
      // the parent owns a header strip; children are laid out underneath it
      if (cell.rect.w > 52) {
        ctx.plot.append(label(ctx, cell.rect.x + 8, cell.rect.y + 12,
          short(cell.name, Math.max(4, Math.floor(cell.rect.w / 7))),
          { anchor: "start", size: 9.2, fill: "var(--nxw-fg,#eef0f3)", weight: 540 }));
      }
    } else if (cell.depth === 0) {
      if (cell.rect.w > 56 && cell.rect.h > 24) {
        ctx.plot.append(label(ctx, cell.rect.x + cell.rect.w / 2, cell.rect.y + cell.rect.h / 2 + 3,
          `${short(cell.name, Math.max(4, Math.floor(cell.rect.w / 7)))}`,
          { size: 10, fill: "var(--nxw-fg,#eef0f3)", weight: 540 }));
      }
    } else if (cell.rect.w > 62 && cell.rect.h > 24) {
      ctx.plot.append(label(ctx, cell.rect.x + cell.rect.w / 2, cell.rect.y + cell.rect.h / 2 + 3,
        short(cell.name, Math.max(4, Math.floor(cell.rect.w / 7.5))),
        { size: 8.2, weight: 520 }));
    }
  });
}

function drawSunburst(ctx) {
  const roots = buildTree(ctx).filter((n) => n.value > 0);
  const total = roots.reduce((a, b) => a + b.value, 0) || 1;
  const cx = ctx.width / 2;
  const cy = ctx.height / 2 + 2;
  const outer = Math.min(ctx.width, ctx.height) * 0.36;
  const ring1 = outer * 0.46;
  const ring2 = outer * 0.78;
  let angle = -Math.PI / 2;
  roots.forEach((root, i) => {
    const span = (root.value / total) * Math.PI * 2;
    const color = ctx.color(i);
    const shape = svg(ctx.doc, "path", {
      d: arcPath(cx, cy, ring1, ring2, angle, angle + Math.max(span, 0.006)),
      class: "nxc-slice",
      style: `fill:${color};fill-opacity:.7;stroke:var(--nxc-core);stroke-width:.9;filter:${glow(ctx, color, 5, 0.3)};animation-delay:${i * 50}ms`,
    });
    ctx.plot.append(tip(ctx, shape, `${root.name}: ${fmt(root.value)}`));
    if (root.children?.length) {
      const childTotal = root.children.reduce((a, b) => a + b.value, 0) || 1;
      let childAngle = angle;
      root.children.forEach((child, ci) => {
        const childSpan = (child.value / childTotal) * Math.max(span, 0.006);
        const childShape = svg(ctx.doc, "path", {
          d: arcPath(cx, cy, ring2 + 1.5, outer, childAngle, childAngle + Math.max(childSpan, 0.005)),
          class: "nxc-slice",
          style: `fill:${color};fill-opacity:${0.34 + (ci % 3) * 0.1};stroke:var(--nxc-glass);stroke-width:.7;animation-delay:${i * 50 + ci * 30}ms`,
        });
        ctx.plot.append(tip(ctx, childShape, `${child.name}: ${fmt(child.value)}`));
        childAngle += childSpan;
      });
    }
    if (span > 0.26) {
      const mid = angle + span / 2;
      const radius = (ring1 + ring2) / 2;
      ctx.plot.append(label(ctx, cx + Math.cos(mid) * radius, cy + Math.sin(mid) * radius + 3, short(root.name, 8), { size: 8.8 }));
    }
    angle += span;
  });
  ctx.plot.append(svg(ctx.doc, "circle", { cx: r(cx), cy: r(cy), r: r(ring1 - 1), style: "fill:none;stroke:var(--nxc-glass);stroke-width:1" }));
  ctx.plot.append(label(ctx, cx, cy + 3, fmt(total), { size: 14, weight: 600, fill: "var(--nxw-fg,#eef0f3)" }));
}

function drawPareto(ctx) {
  const item = ctx.series[0];
  const pairs = ctx.cats.slice(0, item.values.length)
    .map((name, i) => ({ name, value: item.values[i] }))
    .sort((a, b) => b.value - a.value);
  const total = pairs.reduce((a, b) => a + Math.max(0, b.value), 0) || 1;
  const max = Math.max(1, ...pairs.map((p) => p.value));
  const fr = frame(ctx, { left: 44, right: 38 });
  yAxis(ctx, fr, 0, max);
  const band = fr.bandW(pairs.length);
  let cum = 0;
  const cumPts = [];
  pairs.forEach((pair, i) => {
    const color = ctx.color(0);
    const top = fr.y(pair.value, 0, max);
    const bar = svg(ctx.doc, "rect", {
      x: r(fr.pad.l + band * i + band * 0.16), y: r(top),
      width: r(band * 0.68), height: r(Math.max(1, fr.floor - top)), rx: 3, class: "nxc-bar",
      style: `fill:${gradient(ctx, color, { from: 0.9, to: 0.2 })};stroke:var(--nxc-glass);stroke-width:.7;animation-delay:${i * 28}ms`,
    });
    ctx.plot.append(tip(ctx, bar, `${pair.name}: ${fmt(pair.value)}`));
    ctx.plot.append(label(ctx, fr.pad.l + band * (i + 0.5), ctx.height - 8, short(pair.name, 9), { size: 8.8 }));
    cum += Math.max(0, pair.value);
    cumPts.push([fr.pad.l + band * (i + 0.5), fr.y((cum / total) * max, 0, max)]);
  });
  ctx.plot.append(svg(ctx.doc, "path", {
    d: smoothPath(cumPts, 0.12), pathLength: "1", class: "nxc-line",
    style: `fill:none;stroke:${ctx.color(4)};stroke-width:2;stroke-linecap:round;filter:${glow(ctx, ctx.color(4), 3.4, 0.5)}`,
  }));
  cumPts.forEach((p, i) => {
    const dot = svg(ctx.doc, "circle", {
      cx: r(p[0]), cy: r(p[1]), r: 2.8, class: "nxc-pt",
      style: `fill:${ctx.color(4)};stroke:var(--nxc-glass);stroke-width:1`,
    });
    ctx.plot.append(tip(ctx, dot, `Cumulative: ${Math.round(((i + 1) / cumPts.length) * 100) > 0 ? "" : ""}${Math.round((pairs.slice(0, i + 1).reduce((a, b) => a + b.value, 0) / total) * 100)}%`));
  });
  [0, 50, 100].forEach((pct) => {
    ctx.plot.append(label(ctx, ctx.width - fr.pad.r + 6, fr.y((pct / 100) * max, 0, max) + 3, `${pct}%`, { anchor: "start", size: 8.6 }));
  });
}

function drawCandlestick(ctx) {
  const candles = ctx.candles.length
    ? ctx.candles.slice(0, 40)
    : ctx.series[0].values.slice(0, 40).map((close, i, arr) => {
      const open = i ? arr[i - 1] : close;
      return { label: ctx.cats[i] ?? String(i + 1), open, close, high: Math.max(open, close), low: Math.min(open, close) };
    });
  const hi = Math.max(...candles.map((c) => c.high));
  const lo = Math.min(...candles.map((c) => c.low));
  const { min, max } = niceDomain(lo, hi);
  const fr = frame(ctx, { left: 46, right: 18 });
  yAxis(ctx, fr, min, max);
  const band = fr.bandW(candles.length);
  const body = Math.max(2, band * 0.56);
  candles.forEach((candle, i) => {
    const up = candle.close >= candle.open;
    const color = up ? ctx.color(1) : ctx.color(3);
    const x = fr.bandX(i, candles.length);
    ctx.plot.append(svg(ctx.doc, "line", {
      x1: r(x), y1: r(fr.y(candle.high, min, max)), x2: r(x), y2: r(fr.y(candle.low, min, max)),
      style: `stroke:${color};stroke-width:1.1;opacity:.9`,
    }));
    const yOpen = fr.y(candle.open, min, max);
    const yClose = fr.y(candle.close, min, max);
    const rect = svg(ctx.doc, "rect", {
      x: r(x - body / 2), y: r(Math.min(yOpen, yClose)), width: r(body),
      height: r(Math.max(1.6, Math.abs(yOpen - yClose))), rx: 1.6, class: "nxc-bar",
      style: `fill:${color};fill-opacity:${up ? 0.85 : 0.8};stroke:var(--nxc-glass);stroke-width:.7;animation-delay:${i * 18}ms`,
    });
    ctx.plot.append(tip(ctx, rect, `${candle.label} · O ${fmt(candle.open)} H ${fmt(candle.high)} L ${fmt(candle.low)} C ${fmt(candle.close)}`));
    if (i % Math.max(1, Math.ceil(candles.length / 8)) === 0) {
      ctx.plot.append(label(ctx, x, ctx.height - 8, short(candle.label, 8), { size: 8.6 }));
    }
  });
}

const RENDERERS = {
  line: (ctx) => drawLine(ctx),
  area: (ctx) => drawLine(ctx, { area: true }),
  bar: (ctx) => drawBar(ctx),
  hbar: (ctx) => drawHBar(ctx),
  stackedBar: (ctx) => drawBar(ctx, { stacked: true }),
  pie: (ctx) => drawPie(ctx),
  donut: (ctx) => drawPie(ctx, { donut: true }),
  histogram: (ctx) => drawHistogram(ctx),
  scatter: (ctx) => drawScatter(ctx),
  bubble: (ctx) => drawScatter(ctx, { bubble: true }),
  box: (ctx) => drawBox(ctx),
  violin: (ctx) => drawViolin(ctx),
  heatmap: (ctx) => drawHeatmap(ctx),
  radar: (ctx) => drawRadar(ctx),
  waterfall: (ctx) => drawWaterfall(ctx),
  funnel: (ctx) => drawFunnel(ctx),
  gantt: (ctx) => drawGantt(ctx),
  treemap: (ctx) => drawTreemap(ctx),
  sunburst: (ctx) => drawSunburst(ctx),
  pareto: (ctx) => drawPareto(ctx),
  candlestick: (ctx) => drawCandlestick(ctx),
};

export function drawChart(spec, options = {}) {
  const doc = options.doc || (typeof document !== "undefined" ? document : null);
  if (!doc || !spec) return null;
  const width = options.width || 560;
  const height = options.height || Math.round(width * 0.54);
  const ctx = makeContext(spec, { doc, width, height, animate: options.animate !== false });
  const render = RENDERERS[ctx.kind] || RENDERERS.line;
  try {
    render(ctx);
  } catch {
    RENDERERS.line(ctx);
  }
  return ctx.root;
}

/* ───────────────────────── legend, table, figure ───────────────────────── */

const CATEGORICAL = new Set(["pie", "donut", "funnel", "treemap", "sunburst"]);

export function chartLegend(spec) {
  const kind = normalizeKind(spec.kind);
  const cats = Array.isArray(spec.categories) ? spec.categories : [];
  const series = Array.isArray(spec.series) ? spec.series : [];
  if (kind === "treemap" || kind === "sunburst") {
    const roots = (Array.isArray(spec.tree) ? spec.tree : []).filter((n) => !n?.parent);
    const names = roots.length ? roots.map((n) => String(n.name ?? "")) : cats;
    return names.slice(0, 8).map((name, i) => ({ label: name, color: paint(i) }));
  }
  if (CATEGORICAL.has(kind)) {
    return cats.slice(0, 8).map((name, i) => ({ label: String(name), color: paint(i) }));
  }
  if (kind === "heatmap") {
    return [
      { label: "low", color: "var(--nxc-5)" },
      { label: "high", color: "var(--nxc-4)" },
    ];
  }
  if (kind === "candlestick") {
    return [{ label: "up", color: "var(--nxc-2)" }, { label: "down", color: "var(--nxc-3)" }];
  }
  if (kind === "waterfall") {
    return [{ label: "gain", color: "var(--nxc-2)" }, { label: "loss", color: "var(--nxc-3)" }, { label: "total", color: "var(--nxc-1)" }];
  }
  if (kind === "pareto") {
    return [{ label: series[0]?.name || "value", color: "var(--nxc-1)" }, { label: "cumulative %", color: "var(--nxc-5)" }];
  }
  const items = series.slice(0, 8).map((item, i) => ({
    label: String(item?.name || `Series ${i + 1}`),
    color: paint(i),
  }));
  if (kind === "histogram" && items.length) {
    items.push({ label: "density", color: paint(1) });
  }
  return items;
}

export function chartTable(spec) {
  const kind = normalizeKind(spec.kind);
  const cats = (Array.isArray(spec.categories) ? spec.categories : []).map((c) => String(c));
  const series = (Array.isArray(spec.series) ? spec.series : []).map((s) => ({
    name: String(s?.name ?? "Series"),
    values: (Array.isArray(s?.values) ? s.values : []).map(Number),
  }));
  const rows = [];
  let head = [String(spec.xLabel || "Point")];
  if (kind === "treemap" || kind === "sunburst") {
    head = ["Item", "Value", "Parent"];
    const tree = Array.isArray(spec.tree) ? spec.tree : [];
    tree.forEach((n) => rows.push([String(n?.name ?? ""), fmt(Number(n?.value)), String(n?.parent ?? "")]));
    if (!rows.length) {
      const names = cats.length ? cats : (series[0]?.values || []).map((_, i) => String(i + 1));
      names.forEach((name, i) => rows.push([name, fmt(series[0]?.values[i]), ""]));
    }
    return { head, rows };
  }
  if (CATEGORICAL.has(kind)) {
    const name = series[0]?.name || "Value";
    head = [String(spec.xLabel || "Item"), name];
    (cats.length ? cats : (series[0]?.values || []).map((_, i) => String(i + 1))).forEach((name, i) => {
      rows.push([name, fmt(series[0]?.values[i])]);
    });
    return { head, rows };
  }
  if (kind === "gantt") {
    head = ["Task", "Start", "End"];
    const tasks = Array.isArray(spec.tasks) ? spec.tasks : [];
    if (tasks.length) {
      tasks.forEach((t) => rows.push([String(t.name ?? ""), fmt(Number(t.start)), fmt(Number(t.end))]));
    } else {
      cats.forEach((name, i) => rows.push([name, fmt(series[0]?.values[i]), fmt(series[1]?.values[i])]));
    }
    return { head, rows };
  }
  if (kind === "candlestick") {
    head = ["Label", "Open", "High", "Low", "Close"];
    const candles = Array.isArray(spec.candles) ? spec.candles : [];
    candles.forEach((c) => rows.push([String(c.label ?? ""), fmt(Number(c.open)), fmt(Number(c.high)), fmt(Number(c.low)), fmt(Number(c.close))]));
    return { head, rows };
  }
  if (kind === "scatter" || kind === "bubble") {
    head = ["#", "x", "y", "size"];
    const points = Array.isArray(spec.points) ? spec.points : [];
    points.forEach((p, i) => rows.push([String(i + 1), fmt(Number(p?.[0])), fmt(Number(p?.[1])), fmt(Number(p?.[2]))]));
    return { head, rows };
  }
  head = head.concat(series.map((s) => s.name));
  const length = Math.max(cats.length, ...series.map((s) => s.values.length));
  for (let i = 0; i < Math.min(length, 40); i += 1) {
    rows.push([cats[i] ?? String(i + 1), ...series.map((s) => fmt(s.values[i]))]);
  }
  return { head, rows };
}

function legendNode(doc, spec) {
  const items = chartLegend(spec);
  if (!items.length) return null;
  const wrap = div(doc, "nxc-legend");
  items.forEach((item) => {
    const key = doc.createElement("span");
    key.className = "nxc-key";
    const swatch = doc.createElement("i");
    swatch.setAttribute("style", `background:${item.color};color:${item.color}`);
    key.append(swatch, doc.createTextNode(item.label));
    wrap.append(key);
  });
  return wrap;
}

function isVersus(spec) {
  if (spec.versus === true) return true;
  const series = Array.isArray(spec.series) ? spec.series : [];
  return series.length === 2 && !CATEGORICAL.has(normalizeKind(spec.kind));
}

const openPanels = [];

function closeFull(doc) {
  // dispose first: a panel removed without its listeners would answer the next
  // Escape and pour a ghost of itself over the page
  for (const entry of openPanels.splice(0)) {
    try { entry.dispose(); } catch { /* already gone */ }
  }
  const open = doc.querySelector(".nxc-full");
  if (open) open.remove();
  const ghost = doc.querySelector(".nxc-ghost");
  if (ghost) ghost.remove();
  if (doc.documentElement) doc.documentElement.style.removeProperty("overflow");
}

function calmMotion(doc) {
  try {
    const view = doc.defaultView;
    return !!(view && typeof view.matchMedia === "function" && view.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch { return false; }
}

const animatable = (node) => !!node && typeof node.animate === "function";

// A rect the panel can grow out of, and fall back into on the way out.
function rectOf(node) {
  if (!node || typeof node.getBoundingClientRect !== "function") return null;
  try {
    const box = node.getBoundingClientRect();
    return box && box.width > 2 && box.height > 2 ? box : null;
  } catch { return null; }
}

/* The panel is not faded in — it is poured out of the card that was tapped.
   Same centre, same size at t=0, then a liquid ease to full size while a ring
   of light spreads from the tap and a sheen crosses the glass. */
function pourOpen(overlay, inner, from, doc, accent) {
  if (!from || calmMotion(doc)) return;
  const rings = [0, 70].map((delay) => {
    const size = Math.max(from.width, from.height, 130);
    const ring = div(doc, "nxc-ripple");
    ring.style.cssText = `left:${r(from.left + from.width / 2 - size / 2)}px;top:${r(from.top + from.height / 2 - size / 2)}px;` +
      `width:${r(size)}px;height:${r(size)}px;animation-delay:${delay}ms;--nxc-accent:${accent}`;
    doc.body.append(ring);
    const view = doc.defaultView;
    const drop = () => ring.remove();
    if (view && typeof view.setTimeout === "function") view.setTimeout(drop, 1200 + delay);
    return ring;
  });
  if (!animatable(inner)) return;
  const to = inner.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const sx = clamp(from.width / to.width, 0.04, 1);
  const sy = clamp(from.height / to.height, 0.04, 1);
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  inner.animate([
    { transform: `translate(${r(dx)}px,${r(dy)}px) scale(${r(sx * 1000) / 1000},${r(sy * 1000) / 1000})`, opacity: 0.4, borderRadius: "16px" },
    { transform: "translate(0px,0px) scale(1,1)", opacity: 1, borderRadius: "22px", offset: 0.72 },
    { transform: "none", opacity: 1, borderRadius: "22px" },
  ], { duration: 620, easing: "cubic-bezier(.19,1,.22,1)" });
  if (animatable(overlay)) {
    overlay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: "ease-out" });
  }
  const sweep = div(doc, "nxc-sweep");
  inner.append(sweep);
  const view = doc.defaultView;
  if (view && typeof view.setTimeout === "function") view.setTimeout(() => sweep.remove(), 1400);
  return rings;
}

// On the way out the panel is reparented into a ghost layer and poured back into
// the card, so the real overlay can leave the DOM immediately (and never trap a tap).
function pourClose(overlay, inner, backTo, doc) {
  if (!backTo || calmMotion(doc) || !animatable(inner)) return false;
  const from = inner.getBoundingClientRect();
  if (!from.width || !from.height) return false;
  const ghost = div(doc, "nxc-ghost");
  const sx = clamp(backTo.width / from.width, 0.04, 1);
  const sy = clamp(backTo.height / from.height, 0.04, 1);
  const dx = backTo.left + backTo.width / 2 - (from.left + from.width / 2);
  const dy = backTo.top + backTo.height / 2 - (from.top + from.height / 2);
  inner.style.transformOrigin = "center center";
  overlay.removeChild(inner);
  ghost.append(inner);
  overlay.remove();
  doc.body.append(ghost);
  const kill = () => ghost.remove();
  try {
    const anim = inner.animate([
      { transform: "translate(0px,0px) scale(1,1)", opacity: 1 },
      { transform: `translate(${r(dx)}px,${r(dy)}px) scale(${r(sx * 1000) / 1000},${r(sy * 1000) / 1000})`, opacity: 0.15 },
    ], { duration: 340, easing: "cubic-bezier(.4,0,.22,1)" });
    if (anim && anim.finished && typeof anim.finished.then === "function") anim.finished.then(kill, kill);
    else {
      const view = doc.defaultView;
      if (view && typeof view.setTimeout === "function") view.setTimeout(kill, 380); else kill();
    }
  } catch { kill(); }
  return true;
}

// Estimate the panel's drawing size before layout, then redraw once it is real:
// a chart rendered into a 720-unit viewBox and then squeezed onto a phone is
// exactly how axis numbers end up 6 pixels tall.
function panelSize(doc) {
  const view = doc.defaultView || {};
  const vw = Number(view.innerWidth) || 390;
  const vh = Number(view.innerHeight) || 780;
  const width = Math.round(clamp(Math.min(1180, vw) - 62, 260, 1044));
  const height = Math.round(clamp(width * (width > 700 ? 0.46 : 0.6), 210, vh * 0.58));
  return { width, height };
}

function openFull(spec, doc, origin) {
  if (!doc?.body) return null;
  closeFull(doc);
  const from = rectOf(origin);
  const overlay = div(doc, "nxc-full");
  overlay.dataset.kind = normalizeKind(spec.kind);
  if (spec.palette) overlay.dataset.palette = normalizePalette(spec.palette);
  if (normalizeSurface(spec.surface) === "light") overlay.dataset.surface = "light";
  const accent = paint(0);
  overlay.style.setProperty("--nxc-accent", accent);
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", spec.title || kindLabel(spec.kind));

  const inner = div(doc, "nxc-full-inner");
  const head = div(doc, "nxc-full-head");
  const title = doc.createElement("b");
  title.textContent = spec.title || kindLabel(spec.kind);
  const kicker = doc.createElement("span");
  kicker.textContent = normaliseKicker(spec);
  const close = doc.createElement("button");
  close.type = "button";
  close.className = "nxc-close";
  close.setAttribute("aria-label", "Close chart");
  close.textContent = "✕";
  head.append(title, kicker, close);

  const plot = div(doc, "nxc-plot");
  const flip = !!from && !calmMotion(doc);
  const size = panelSize(doc);
  let drawnAt = 0;
  const paintPanel = (animate) => {
    const box = plot.clientWidth ? { width: Math.round(plot.clientWidth) } : null;
    const w = box ? Math.max(260, box.width) : size.width;
    const h = box ? Math.round(clamp(w * (w > 700 ? 0.46 : 0.6), 210, size.height * 1.2)) : size.height;
    const svg = drawChart(spec, { doc, width: w, height: h, animate });
    if (!svg) return;
    const old = plot.querySelector("svg");
    if (old) old.remove();
    plot.prepend(svg);
    drawnAt = w;
  };
  // when the panel is being poured out of the card, the marks wait for it to land
  paintPanel(!flip);

  const previousOverflow = doc.documentElement ? doc.documentElement.style.overflow : "";
  const returnFocus = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
  const view = doc.defaultView;
  let closed = false;
  const onKey = (event) => {
    if (event.key === "Escape" || event.key === "Esc") {
      event.stopPropagation();
      event.preventDefault();
      finish();
    }
  };
  const onResize = () => {
    const w = plot.clientWidth ? Math.round(plot.clientWidth) : 0;
    if (w && Math.abs(w - drawnAt) > 12) paintPanel(false);
  };
  const entry = {
    dispose() {
      closed = true;
      doc.removeEventListener("keydown", onKey, true);
      if (view && view.removeEventListener) view.removeEventListener("resize", onResize);
      const at = openPanels.indexOf(entry);
      if (at >= 0) openPanels.splice(at, 1);
    },
  };
  const finish = () => {
    if (closed) return;
    entry.dispose();
    if (doc.documentElement) {
      if (previousOverflow) doc.documentElement.style.overflow = previousOverflow;
      else doc.documentElement.style.removeProperty("overflow");
    }
    if (!pourClose(overlay, inner, from, doc)) overlay.remove();
    if (returnFocus && typeof returnFocus.focus === "function") {
      try { returnFocus.focus(); } catch { /* the element may be gone */ }
    }
  };
  openPanels.push(entry);
  close.addEventListener("click", finish);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) finish();
  });
  plot.addEventListener("click", finish);
  doc.addEventListener("keydown", onKey, true);
  if (view && view.addEventListener) view.addEventListener("resize", onResize);
  if (doc.documentElement) doc.documentElement.style.setProperty("overflow", "hidden");

  inner.append(head, plot);
  const legend = legendNode(doc, spec);
  if (legend) inner.append(legend);
  overlay.append(inner);
  overlay.classList.toggle("nxc-flip", flip);
  doc.body.append(overlay);

  // the panel is measured once it is in the document, then redrawn at that size
  if (view && typeof view.requestAnimationFrame === "function") {
    view.requestAnimationFrame(() => {
      if (closed) return;
      const w = plot.clientWidth ? Math.round(plot.clientWidth) : 0;
      if (w && Math.abs(w - drawnAt) > 12) paintPanel(false);
    });
  }
  pourOpen(overlay, inner, from, doc, accent);
  if (flip && view && typeof view.setTimeout === "function") {
    view.setTimeout(() => { if (!closed) paintPanel(true); }, 560);
  }
  try { close.focus(); } catch { /* focus is a nicety */ }
  return overlay;
}


function normaliseKicker(spec) {
  const base = kindLabel(spec.kind).toUpperCase();
  return isVersus(spec) ? `${base} · VS` : base;
}

// The complete figure: chart surface, tap-to-expand, legend, and the loose
// "tap to fill the screen" affordance.
export function chartFigure(spec, options = {}) {
  const doc = options.doc || (typeof document !== "undefined" ? document : null);
  if (!doc || !spec) return null;
  ensureChartStyles(doc);
  const kind = normalizeKind(spec.kind);
  const figure = div(doc, "nxc");
  figure.dataset.kind = kind;
  if (spec.palette) figure.dataset.palette = normalizePalette(spec.palette);
  if (normalizeSurface(spec.surface) === "light") figure.dataset.surface = "light";
  if (isVersus(spec)) figure.dataset.versus = "true";
  figure.style.setProperty("--nxc-accent", paint(0));

  const plot = div(doc, "nxc-plot");
  plot.setAttribute("tabindex", "0");
  plot.setAttribute("role", "button");
  plot.setAttribute("aria-label", `${spec.title || kindLabel(kind)} — tap to expand`);
  const expand = doc.createElement("button");
  expand.type = "button";
  expand.className = "nxc-expand";
  expand.setAttribute("aria-label", "Expand chart to full screen");
  expand.textContent = "⤢";
  expand.addEventListener("click", (event) => {
    event.stopPropagation();
    openFull(spec, doc, plot);
  });
  plot.append(expand);
  plot.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openFull(spec, doc, plot);
    }
  });

  // One unit = one CSS pixel, so a tick label is the size it says it is.
  // The first pass runs before layout (a sane 560×300 default); the second,
  // after the card is measured, is the one people actually read.
  let drawnW = 0;
  const paintPlot = (animate) => {
    const measured = Math.round(plot.clientWidth || 0);
    const width = Math.max(280, measured || 560);
    const height = Math.round(clamp(options.height || width * 0.58, 190, 340));
    const next = drawChart(spec, { doc, width, height, animate });
    if (!next) return;
    // swap in one step: the plot is never empty between passes, so a re-measure
    // can't leave a blank (and therefore black) frame on screen
    const old = plot.querySelector("svg");
    if (old) old.replaceWith(next);
    else plot.insertBefore(next, expand);
    drawnW = measured || 560;
  };
  paintPlot(true);
  // the first measured pass replays the entrance (the provisional pass is
  // replaced before anyone sees it); later resizes must not re-animate
  let settled = 0;
  const remeasure = () => {
    const width = Math.round(plot.clientWidth || 0);
    if (!width || Math.abs(width - drawnW) < 8) return;
    paintPlot(settled++ === 0);
  };
  const view = doc.defaultView;
  if (view && typeof view.requestAnimationFrame === "function") {
    view.requestAnimationFrame(() => view.requestAnimationFrame(remeasure));
  }
  try {
    if (view && typeof view.ResizeObserver === "function") {
      new view.ResizeObserver(remeasure).observe(plot);
    } else if (view && typeof view.addEventListener === "function") {
      view.addEventListener("resize", remeasure);
    }
  } catch { /* measuring is an enhancement, never a requirement */ }

  const hint = div(doc, "nxc-hint");
  const kicker = doc.createElement("b");
  kicker.textContent = normaliseKicker(spec);
  hint.append(kicker, doc.createTextNode("· tap to fill the screen"));

  // curated palettes only — a chart can be recoloured, never made garish
  const rail = div(doc, "nxc-palettes");
  const railLabel = doc.createElement("span");
  railLabel.textContent = "colour";
  rail.append(railLabel);
  const applyPalette = (name) => {
    const palette = normalizePalette(name);
    figure.dataset.palette = palette;
    const card = typeof figure.closest === "function" ? figure.closest(".nxw-chart") : null;
    if (card) card.dataset.palette = palette;
    rail.querySelectorAll(".nxc-swatch").forEach((swatch) => {
      swatch.setAttribute("aria-pressed", swatch.getAttribute("data-palette") === palette ? "true" : "false");
    });
    return palette;
  };
  PALETTES.forEach((name) => {
    const swatch = doc.createElement("button");
    swatch.type = "button";
    swatch.className = "nxc-swatch";
    swatch.dataset.palette = name;
    swatch.setAttribute("aria-label", `${name} palette`);
    swatch.setAttribute("aria-pressed", name === normalizePalette(spec.palette) ? "true" : "false");
    swatch.addEventListener("click", (event) => {
      event.stopPropagation();
      applyPalette(name);
    });
    rail.append(swatch);
  });

  figure.append(plot, hint);
  const legend = legendNode(doc, spec);
  if (legend) figure.append(legend);
  figure.append(rail);
  // the full-screen panel keeps whatever palette is on screen
  plot.addEventListener("click", () => openFull({ ...spec, palette: figure.dataset.palette || spec.palette }, doc, plot), { once: false });
  return figure;
}

export const chartInternals = { boxStats, ticks, smoothPath, arcPath, gaussian };
