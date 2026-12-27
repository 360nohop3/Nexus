// Interactive widgets for Nexus replies. One module, one design language,
// mounted by both UIs (the liquid-glass page and the main workspace).
//
// A widget is pure presentation plus local state; when it needs to talk back
// it calls ctx.send(text), which becomes the user's next message. Nothing
// here trusts the spec: schema validation already ran in widgets-schema.mjs,
// and every user-visible string goes through textContent or esc().
import { normalizeWidget } from "./widgets-schema.mjs";
import { chartFigure, chartTable, kindLabel, ensureChartStyles } from "./charts.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";

export function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "style") Object.assign(node.style, value);
    else if (key.startsWith("on") && typeof value === "function")
      node.addEventListener(key.slice(2).toLowerCase(), bindHandler(value));
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  for (const kid of kids.flat(4)) {
    if (kid == null || kid === false || kid === "") continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

// SVG attribute names are case-sensitive (viewBox, refX, markerWidth...), so
// a generic camelCase→kebab pass silently produces view-box and breaks scaling.
const SVG_EXACT = new Set([
  "viewBox", "preserveAspectRatio", "refX", "refY", "markerWidth", "markerHeight",
  "markerUnits", "gradientUnits", "patternUnits", "textAnchor", "fontSize",
  "fontWeight", "strokeWidth", "strokeDasharray", "strokeLinecap", "strokeLinejoin",
  "vectorEffect", "clipPath", "clipRule", "fillOpacity", "stopColor", "stopOpacity",
]);

function s(tag, attrs = {}, ...kids) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === "text") node.textContent = value;
    else if (SVG_EXACT.has(key)) node.setAttribute(key, String(value));
    else node.setAttribute(key.split(/(?=[A-Z])/).join("-").toLowerCase(), String(value));
  }
  for (const kid of kids.flat(3)) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

// Raw append/replaceChildren turn null into the text "null"; drop them.
const kids = (list) => list.filter((kid) => kid != null && kid !== false && kid !== "");

const prefersReduced = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ───────────── styles (injected once, themed by the host's CSS variables) ───────────── */

const CSS = `
.nxw{--nxw-fg:var(--fg,#eef0f3);--nxw-fg2:var(--fg2,rgba(232,236,244,.66));--nxw-line:var(--line,rgba(255,255,255,.14));
  --nxw-soft:var(--soft,rgba(255,255,255,.07));--nxw-bg:rgba(255,255,255,.032);--nxw-mono:var(--mono,"JetBrains Mono",ui-monospace,Menlo,monospace);
  --nxw-ok:#5ef0b0;--nxw-warn:#ffbd4a;--nxw-bad:#ff6f7d;--nxw-sp:cubic-bezier(.22,1,.36,1);
  margin:12px 0 2px;border:1px solid var(--nxw-line);border-radius:16px;background:var(--nxw-bg);color:var(--nxw-fg);
  font-size:14px;line-height:1.55;overflow:hidden}
body[data-theme="day"] .nxw,.app.light .nxw{--nxw-bg:rgba(255,255,255,.6);--nxw-ok:#12915f;--nxw-warn:#a06a00;--nxw-bad:#c02a3c}
.nxw *{box-sizing:border-box}
.nxw-head{display:flex;align-items:center;gap:8px;padding:11px 14px;border-bottom:1px solid var(--nxw-line)}
.nxw-head b{font-size:13px;font-weight:560;letter-spacing:-.005em;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nxw-tag{font-size:10px;letter-spacing:.07em;text-transform:uppercase;color:var(--nxw-fg2);border:1px solid var(--nxw-line);border-radius:6px;padding:1.5px 5px;flex:none}
.nxw-body{padding:13px 14px}
.nxw-note{margin:0;padding:9px 14px;border-top:1px solid var(--nxw-line);font-size:11.5px;color:var(--nxw-fg2)}
.nxw p{margin:0 0 9px;font-size:13.5px}
.nxw p:last-child{margin-bottom:0}
.nxw-q{font-size:14px;font-weight:520;margin:0 0 11px;letter-spacing:-.005em}
.nxw-sub{font-size:12px;color:var(--nxw-fg2);margin:8px 0 0}
.nxw-opts{display:flex;flex-direction:column;gap:7px}
.nxw-opt{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid var(--nxw-line);background:transparent;
  color:inherit;border-radius:11px;padding:9px 12px;font:inherit;font-size:13px;cursor:pointer;transition:background .18s var(--nxw-sp),border-color .18s var(--nxw-sp)}
.nxw-opt:hover{background:var(--nxw-soft)}
.nxw-opt[aria-pressed="true"],.nxw-opt.is-picked{border-color:var(--nxw-fg);background:color-mix(in srgb,var(--nxw-fg) 12%,transparent)}
.nxw-opt.is-right{border-color:var(--nxw-ok);color:var(--nxw-ok)}
.nxw-opt.is-wrong{border-color:var(--nxw-bad);color:var(--nxw-bad)}
.nxw-opt small{display:block;color:var(--nxw-fg2);font-size:11.5px;margin-top:2px}
.nxw-opt .nxw-k{width:19px;height:19px;border-radius:6px;border:1px solid var(--nxw-line);display:grid;place-items:center;font-size:10.5px;flex:none;color:var(--nxw-fg2)}
.nxw-opt.is-picked .nxw-k,.nxw-opt.is-right .nxw-k{border-color:currentColor;color:inherit}
.nxw-btn{font:inherit;font-size:12.5px;padding:7px 12px;border-radius:9px;border:1px solid var(--nxw-line);background:var(--nxw-soft);color:inherit;cursor:pointer;transition:background .18s var(--nxw-sp)}
.nxw-btn:hover{background:color-mix(in srgb,var(--nxw-fg) 14%,transparent)}
.nxw-btn.primary{background:var(--nxw-fg);color:#0b0c0f;border-color:transparent;font-weight:540}
.nxw-btn:disabled{opacity:.45;pointer-events:none}
.nxw-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.nxw-row.end{justify-content:flex-end}
.nxw-chips{display:flex;gap:7px;flex-wrap:wrap}
.nxw-chip{font:inherit;font-size:12.5px;padding:6px 12px;border-radius:999px;border:1px solid var(--nxw-line);background:transparent;color:inherit;cursor:pointer}
.nxw-chip:hover{background:var(--nxw-soft)}
.nxw-bar{height:6px;border-radius:4px;background:var(--nxw-soft);overflow:hidden}
.nxw-bar i{display:block;height:100%;background:var(--nxw-fg);border-radius:4px;transition:width .45s var(--nxw-sp)}
.nxw-poll-row{display:flex;flex-direction:column;gap:6px;padding:9px 0;border-bottom:1px solid var(--nxw-line)}
.nxw-poll-row:last-child{border-bottom:0}
.nxw-poll-row .nxw-row{gap:10px;justify-content:space-between}
.nxw-poll-row b{font-weight:520;font-size:13px}
.nxw-pct{font-size:11.5px;color:var(--nxw-fg2);font-variant-numeric:tabular-nums;flex:none}
.nxw-grid{display:grid;gap:9px;grid-template-columns:repeat(auto-fit,minmax(126px,1fr))}
.nxw-card{text-align:left;border:1px solid var(--nxw-line);border-radius:12px;padding:11px;background:transparent;color:inherit;font:inherit;cursor:pointer;
  display:flex;flex-direction:column;gap:6px;transition:background .18s var(--nxw-sp),transform .18s var(--nxw-sp)}
.nxw-card:hover{background:var(--nxw-soft);transform:translateY(-1px)}
.nxw-card.is-picked{border-color:var(--nxw-fg)}
.nxw-card b{font-size:12.5px;font-weight:540}
.nxw-card small{font-size:11.5px;color:var(--nxw-fg2);line-height:1.45}
.nxw-card .nxw-thumb{height:78px;border-radius:8px;background:var(--nxw-soft);overflow:hidden;display:grid;place-items:center;font-size:18px;color:var(--nxw-fg2)}
.nxw-card img{width:100%;height:100%;object-fit:cover;display:block}
.nxw-field{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}
.nxw-field label{font-size:11.5px;color:var(--nxw-fg2);letter-spacing:.01em}
.nxw-field input,.nxw-field select,.nxw-field textarea{font:inherit;font-size:13px;padding:8px 10px;border-radius:9px;border:1px solid var(--nxw-line);
  background:var(--nxw-soft);color:inherit;width:100%}
.nxw-field textarea{min-height:62px;resize:vertical}
.nxw-stars{display:flex;gap:5px}
.nxw-star{width:32px;height:32px;border-radius:8px;border:1px solid var(--nxw-line);background:transparent;color:inherit;cursor:pointer;font-size:13px;display:grid;place-items:center}
.nxw-star.is-on{background:var(--nxw-fg);color:#0b0c0f;border-color:transparent;font-weight:560}
.nxw-flip{position:relative;border:1px solid var(--nxw-line);border-radius:13px;padding:18px;min-height:104px;display:grid;place-items:center;text-align:center;
  font-size:14px;cursor:pointer;background:var(--nxw-soft);transition:background .2s var(--nxw-sp)}
.nxw-flip small{position:absolute;top:8px;left:12px;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--nxw-fg2)}
.nxw-meta{display:flex;gap:6px;flex-wrap:wrap;font-size:11.5px;color:var(--nxw-fg2);margin-bottom:10px}
.nxw-meta span{border:1px solid var(--nxw-line);border-radius:999px;padding:2px 9px}
.nxw-table{width:100%;border-collapse:collapse;font-size:12.5px}
.nxw-table th,.nxw-table td{border:1px solid var(--nxw-line);padding:7px 9px;text-align:left;vertical-align:top}
.nxw-table th{font-weight:540;color:var(--nxw-fg2);font-size:11.5px;letter-spacing:.02em}
.nxw-table td.nxw-num{text-align:right;font-variant-numeric:tabular-nums}
.nxw-scroll{overflow:auto;max-height:340px}
.nxw-th-btn{font:inherit;font-size:11.5px;color:inherit;letter-spacing:.02em;background:none;border:0;padding:0;cursor:pointer;
  display:inline-flex;align-items:center;gap:5px}
.nxw-th-btn:hover{color:var(--nxw-fg)}
.nxw-th-btn::after{content:"";width:0;height:0;border-left:3.5px solid transparent;border-right:3.5px solid transparent;
  border-bottom:5px solid currentColor;opacity:0;transition:opacity .15s ease,transform .15s ease}
.nxw-table th[data-dir] .nxw-th-btn{color:var(--nxw-fg)}
.nxw-table th[data-dir] .nxw-th-btn::after{opacity:.7}
.nxw-table th[data-dir="2"] .nxw-th-btn::after{transform:rotate(180deg)}
.nxw-changed{box-shadow:inset 0 -2px 0 0 rgba(255,189,74,.5)}
.nxw-filter{flex:1;min-width:110px;font:inherit;font-size:12px;border:1px solid var(--nxw-line);border-radius:9px;
  padding:6px 9px;background:transparent;color:inherit}
.nxw-fc-wrap .nxw-scroll{overflow-x:auto}
.nxw-fc{display:block;width:100%;height:auto;min-width:340px}
.nxw-fc-edge{fill:none;stroke:var(--nxw-line);stroke-width:1.15}
.nxw-fc-edge-label{fill:var(--nxw-fg2);font-size:10px;font-family:var(--nxw-mono)}
.nxw-fc-node{stroke-linejoin:round}
.nxw-fc-node-label{fill:var(--nxw-fg);font-size:11px;letter-spacing:-.005em}
.nxw-fc-node-detail{fill:var(--nxw-fg2);font-size:9px;font-family:var(--nxw-mono)}
.nxw-map{cursor:grab;touch-action:none}
.nxw-map.is-dragging{cursor:grabbing}
.nxw-map-label{fill:var(--nxw-fg);pointer-events:none}
.nxw-map-bar{display:flex;align-items:center;gap:6px;margin-top:9px}
.nxw-map-bar .nxw-btn{min-width:34px;justify-content:center}
.nxw-map-bar .nxw-sub{margin:0}
.nxw-empty{font-size:11.5px;color:var(--nxw-fg2);padding:8px 2px;margin:0}
.nxw-calc-grid{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:12px}
.nxw-calc-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.nxw-calc-field small{font-size:11px;color:var(--nxw-fg2);letter-spacing:.03em;text-transform:uppercase}
.nxw-calc-field span{display:flex;align-items:center;gap:8px;min-width:0}
.nxw-calc-field input[type="number"],.nxw-calc-field select{font:inherit;font-size:13px;color:inherit;background:transparent;
  border:1px solid var(--nxw-line);border-radius:9px;padding:6px 8px;width:100%;min-width:0}
.nxw-calc-field input[type="range"]{flex:1;min-width:0;accent-color:var(--nxw-ok)}
.nxw-calc-read{font-size:12px;font-variant-numeric:tabular-nums;color:var(--nxw-fg)}
.nxw-calc-toggle{font:inherit;font-size:12px;color:inherit;background:transparent;border:1px solid var(--nxw-line);
  border-radius:9px;padding:6px 12px;cursor:pointer}
.nxw-calc-toggle[aria-pressed="true"]{background:var(--nxw-fg);color:#0b0c0f;font-weight:560}
.nxw-calc-out{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}
.nxw-calc-line{display:flex;flex-direction:column;gap:2px;padding:9px 11px;border-radius:10px;background:var(--nxw-soft)}
.nxw-calc-line small{font-size:11px;color:var(--nxw-fg2)}
.nxw-calc-line b{font-size:17px;font-weight:600;font-variant-numeric:tabular-nums}
.nxw-calc-line.is-error b{color:var(--nxw-fg2)}
.nxw-calc-bars{display:flex;flex-direction:column;gap:6px;margin-top:11px}
.nxw-calc-bar{display:grid;grid-template-columns:minmax(60px,auto) 1fr auto;gap:8px;align-items:center;font-size:11.5px;color:var(--nxw-fg2)}
.nxw-calc-bar i{display:block;height:7px;border-radius:4px;background:var(--nxw-ok);min-width:2px}
.nxw-calc-bar b{font-variant-numeric:tabular-nums;color:var(--nxw-fg)}
.nxw-kpis{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));margin-bottom:11px}
.nxw-kpi{display:flex;flex-direction:column;gap:2px;padding:9px 11px;border-radius:10px;background:var(--nxw-soft);min-width:0}
.nxw-kpi small{font-size:10.5px;color:var(--nxw-fg2);letter-spacing:.04em;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nxw-kpi b{font-size:18px;font-weight:600;font-variant-numeric:tabular-nums}
.nxw-kpi-delta{font-size:10.5px}
.nxw-kpi-delta.up{color:var(--nxw-ok)}
.nxw-kpi-delta.down{color:var(--nxw-bad)}
.nxw-kpi-delta.muted{color:var(--nxw-fg2)}
.nxw-spark{margin-bottom:11px}
.nxw-spark>small{font-size:11px;color:var(--nxw-fg2);letter-spacing:.03em;text-transform:uppercase}
.nxw-spark-svg{width:100%;height:76px;display:block;margin-top:4px}
.nxw-spark-line{fill:none;stroke:var(--nxw-ok);stroke-width:2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
.nxw-spark-area{fill:var(--nxw-soft);stroke:none}
.nxw-spark-dot{fill:var(--nxw-ok)}
.nxw-tl{position:relative;padding-left:20px}
.nxw-tl::before{content:"";position:absolute;left:5px;top:4px;bottom:4px;width:1px;background:var(--nxw-line)}
.nxw-tl-item{position:relative;padding:0 0 14px}
.nxw-tl-item:last-child{padding-bottom:0}
.nxw-tl-item::before{content:"";position:absolute;left:-19px;top:5px;width:7px;height:7px;border-radius:50%;background:var(--nxw-fg)}
.nxw-tl-item b{font-size:12.5px;font-weight:540;display:block}
.nxw-tl-item small{font-size:11px;color:var(--nxw-fg2);letter-spacing:.03em;text-transform:uppercase}
.nxw-tl-item p{font-size:12.5px;color:var(--nxw-fg2);margin:3px 0 0}
.nxw-diff{font-family:var(--nxw-mono);font-size:11.8px;line-height:1.65;overflow:auto;max-height:320px;border:1px solid var(--nxw-line);border-radius:10px;padding:9px 0;background:rgba(0,0,0,.16)}
body[data-theme="day"] .nxw-diff,.app.light .nxw-diff{background:rgba(20,30,70,.04)}
.nxw-diff div{padding:0 10px;white-space:pre-wrap;word-break:break-word}
.nxw-diff .add{background:color-mix(in srgb,var(--nxw-ok) 16%,transparent);color:var(--nxw-ok)}
.nxw-diff .del{background:color-mix(in srgb,var(--nxw-bad) 16%,transparent);color:var(--nxw-bad)}
.nxw-diff .ctx{color:var(--nxw-fg2)}
.nxw-frame{width:100%;border:1px solid var(--nxw-line);border-radius:11px;background:#fff;display:block}
.nxw-code{font-family:var(--nxw-mono);font-size:12px;line-height:1.6;width:100%;min-height:150px;resize:vertical;border:1px solid var(--nxw-line);
  border-radius:10px;padding:10px;background:rgba(0,0,0,.18);color:inherit}
body[data-theme="day"] .nxw-code,.app.light .nxw-code{background:rgba(20,30,70,.04)}
.nxw-strip{display:flex;gap:8px;overflow-x:auto;padding-bottom:2px}
.nxw-slot{flex:none;font:inherit;font-size:12px;border:1px solid var(--nxw-line);border-radius:9px;padding:7px 10px;background:transparent;color:inherit;cursor:pointer}
.nxw-slot.is-picked{background:var(--nxw-fg);color:#0b0c0f;font-weight:540}
.nxw-steps{display:flex;gap:10px;align-items:center;font-size:11.5px;color:var(--nxw-fg2);margin-top:10px}
.nxw-dots{display:flex;gap:4px}
.nxw-dots i{width:5px;height:5px;border-radius:50%;background:var(--nxw-line)}
.nxw-dots i.on{background:var(--nxw-fg)}
.nxw-goal{margin-bottom:11px}
.nxw-goal .nxw-row{justify-content:space-between;margin-bottom:5px}
.nxw-goal b{font-size:12.5px;font-weight:520}
.nxw-goal span{font-size:11.5px;color:var(--nxw-fg2);font-variant-numeric:tabular-nums}
.nxw-banner{font-size:12px;padding:8px 11px;border-radius:9px;background:var(--nxw-soft);margin-bottom:10px;color:var(--nxw-fg2)}
.nxw-ok{color:var(--nxw-ok)}.nxw-bad{color:var(--nxw-bad)}.nxw-warn{color:var(--nxw-warn)}
.nxw-mono{font-family:var(--nxw-mono);font-size:12px}
.nxw-hidden{display:none!important}
.nxw{position:relative}
.nxw-perfect{border-color:rgba(94,240,176,.45)!important}
.nxw-banner.nxw-perfect{background:rgba(94,240,176,.14);color:#c9ffe8}
.nxw-confetti{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;border-radius:inherit}
@keyframes nxwPerfectIn{from{transform:scale(.96);opacity:.4}to{transform:none;opacity:1}}
.nxw-perfect{animation:nxwPerfectIn .4s cubic-bezier(.22,1,.36,1) both}
.nxw.revived{animation:nxwRevive .46s cubic-bezier(.22,1,.36,1) both}
@keyframes nxwRevive{from{opacity:0;translate:0 7px;filter:blur(2px)}to{opacity:1;translate:0 0;filter:blur(0)}}
@media (prefers-reduced-motion:reduce){.nxw *{transition:none!important;animation:none!important}.nxw.revived{animation:none!important}}
`;

let styled = false;
export function ensureWidgetStyles(doc) {
  const target = doc || (typeof document !== "undefined" ? document : null);
  if (styled || !target?.head) return;
  const tag = target.createElement("style");
  tag.id = "nxw-styles";
  tag.textContent = CSS;
  target.head.append(tag);
  styled = true;
}

/* ───────────── shared shell + small parts ───────────── */

const TAGS = {
  poll: "Poll", mcq: "Question", quiz: "Quiz", quizfile: "Quiz", pick: "Pick one",
  chips: "Quick replies", form: "Form", rating: "Rating", flashcards: "Flashcards",
  tutor: "Tutor", timeline: "Timeline", conceptmap: "Concept map", chart: "Chart",
  compare: "Comparison", sheet: "Sheet", map: "Map", schedule: "Scheduler",
  diff: "Diff", imagevariants: "Variants", stylepicker: "Styles", slides: "Slides",
  storybook: "Story", audio: "Audio", miniapp: "Mini app", playground: "Playground",
  booking: "Booking", products: "Products", recipe: "Recipe", itinerary: "Itinerary",
  board: "Board", recap: "Recap", onboarding: "Setup", checkin: "Check-in", goal: "Goals",
  calculator: "Calculator", dashboard: "Dashboard", flowchart: "Diagram",
};

function shell(spec, body, { tag, header = true } = {}) {
  const node = h("section", { class: "nxw", "data-nxw": spec.type });
  if (header && spec.title) {
    node.append(
      h("header", { class: "nxw-head" },
        h("b", { text: spec.title }),
        h("span", { class: "nxw-tag", text: tag || TAGS[spec.type] || "" }),
      ),
    );
  }
  node.append(h("div", { class: "nxw-body" }, body));
  if (spec.note) node.append(h("p", { class: "nxw-note", text: spec.note }));
  return node;
}

function sendButton(label, getText) {
  return h("button", {
    type: "button",
    class: "nxw-btn primary",
    text: label,
    onclick(event) {
      const button = event.currentTarget;
      const text = getText();
      if (!text) return;
      button.disabled = true;
      button.textContent = "Sent";
      send(text);
    },
  });
}

// Every rendered widget owns its send callback; capture-phase listeners on
// the widget root point CURRENT_SEND at the right host before a handler runs,
// so several widgets on one page never talk to each other's context.
let CURRENT_SEND = null;
let RENDER_BIND = null;
function send(text) {
  try {
    CURRENT_SEND?.(text);
  } catch {
    /* host handles its own errors */
  }
}

// A handler remembers which widget created it, so a click always reaches the
// right host — several widgets on one page never share a send callback.
const HANDLER_PROPS = [
  "onclick", "oninput", "onchange", "onkeydown", "onsubmit", "onmouseenter",
  "onmouseleave", "onfocus", "onblur", "onpointerdown",
];
function bindHandler(fn) {
  if (typeof fn !== "function") return fn;
  const bind = RENDER_BIND || CURRENT_SEND || null;
  return function (event) {
    const previous = CURRENT_SEND;
    if (bind) CURRENT_SEND = bind;
    try {
      return fn.call(this, event);
    } finally {
      CURRENT_SEND = previous;
    }
  };
}
function bindTree(node) {
  for (const element of [node, ...node.querySelectorAll("*")]) {
    for (const prop of HANDLER_PROPS) {
      const value = element?.[prop];
      if (typeof value === "function" && !value.__nxwBound) {
        const wrapped = bindHandler(value);
        wrapped.__nxwBound = true;
        element[prop] = wrapped;
      }
    }
  }
}

/* ───────────── renderers ───────────── */

const R = {};

R.poll = (spec) => {
  const counts = new Map(spec.options.map((o) => [o.label, 0]));
  let mine = new Set();
  const rows = h("div");
  const paint = () => {
    rows.replaceChildren();
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    for (const option of spec.options) {
      const count = counts.get(option.label) || 0;
      const pct = total ? Math.round((count / total) * 100) : 0;
      rows.append(
        h("div", { class: "nxw-poll-row" },
          h("div", { class: "nxw-row" },
            h("b", { text: option.label }),
            h("span", { class: "nxw-pct", text: total ? `${pct}% · ${count}` : "—" }),
          ),
          h("div", { class: "nxw-bar" }, h("i", { style: { width: `${total ? Math.max(pct, 2) : 0}%` } })),
        ),
      );
    }
  };
  const buttons = h("div", { class: "nxw-opts" });
  for (const option of spec.options) {
    buttons.append(
      h("button", {
        type: "button",
        class: "nxw-opt",
        "aria-pressed": "false",
        onclick(event) {
          const button = event.currentTarget;
          const on = button.getAttribute("aria-pressed") === "true";
          if (!spec.multi) {
            for (const other of buttons.children) {
              if (other !== button) {
                other.setAttribute("aria-pressed", "false");
                const label = other.querySelector("b, span").textContent;
                if (other !== button && mine.has(label)) counts.set(label, Math.max(0, counts.get(label) - 1));
              }
              other.classList.remove("is-picked");
            }
            mine = new Set();
          }
          if (on) {
            button.setAttribute("aria-pressed", "false");
            button.classList.remove("is-picked");
            mine.delete(option.label);
            counts.set(option.label, Math.max(0, counts.get(option.label) - 1));
          } else {
            button.setAttribute("aria-pressed", "true");
            button.classList.add("is-picked");
            mine.add(option.label);
            counts.set(option.label, counts.get(option.label) + 1);
          }
          paint();
          footer.replaceChildren(
            h("div", { class: "nxw-row" },
              h("span", { class: "nxw-sub", text: mine.size ? "Your vote is counted here." : "" }),
              h("span", { style: { flex: "1" } }),
              sendButton(spec.multi ? "Send choices" : "Send vote", () => (mine.size ? `Voted: ${[...mine].join(", ")}${spec.title ? ` — poll: ${spec.title}` : ""}` : "")),
            ),
          );
        },
      },
        h("span", { class: "nxw-k", text: option.label.slice(0, 1).toUpperCase() }),
        h("span", {}, h("b", { text: option.label }), option.detail ? h("small", { text: option.detail }) : null),
      ),
    );
  }
  const footer = h("div", { style: { marginTop: "11px" } });
  paint();
  return shell(spec, h("div", {}, buttons, h("div", { style: { marginTop: "10px" } }, rows), footer));
};

R.chips = (spec) =>
  shell(spec, h("div", { class: "nxw-chips" },
    spec.options.map((option) =>
      h("button", {
        type: "button", class: "nxw-chip", text: option.label,
        onclick(event) {
          event.currentTarget.disabled = true;
          event.currentTarget.style.opacity = ".55";
          send(option.value || option.label);
        },
      }),
    ),
  ));

R.mcq = (spec) => {
  const body = h("div");
  let answered = null;
  const feedback = h("div", { style: { marginTop: "10px" } });
  const opts = h("div", { class: "nxw-opts" });
  spec.options.forEach((option, index) => {
    opts.append(
      h("button", {
        type: "button", class: "nxw-opt",
        onclick() {
          if (answered != null) return;
          answered = index;
          const correctIndex = spec.options.findIndex((o) => o.correct);
          for (const [i, node] of [...opts.children].entries()) {
            node.disabled = true;
            if (correctIndex >= 0 && i === correctIndex) node.classList.add("is-right");
            else if (i === index) node.classList.add("is-wrong");
          }
          const right = correctIndex >= 0 && index === correctIndex;
          feedback.append(
            h("p", { class: right ? "nxw-ok" : "nxw-bad", text: right ? "Correct." : correctIndex >= 0 ? `Not quite — the answer is “${spec.options[correctIndex].label}”.` : "Choice recorded." }),
            spec.explanation ? h("p", { class: "nxw-sub", text: spec.explanation }) : null,
            h("div", { class: "nxw-row", style: { marginTop: "8px" } },
              sendButton("Send answer", () => `My answer to “${spec.question}”: ${option.label}`),
            ),
          );
        },
      },
        h("span", { class: "nxw-k", text: String.fromCharCode(65 + index) }),
        h("span", {},
          h("b", { text: option.label }),
          option.detail ? h("small", { text: option.detail }) : null,
        ),
      ),
    );
  });
  body.append(h("p", { class: "nxw-q", text: spec.question }), opts, feedback);
  return shell(spec, body);
};

function quizBody(spec, onPerfect) {
  const body = h("div");
  let index = 0;
  let score = 0;
  const answers = [];
  const stage = h("div");
  body.append(stage);
  const paint = () => {
    stage.replaceChildren();
    if (index >= spec.questions.length) {
      const perfect = spec.questions.length > 0 && score === spec.questions.length;
      if (perfect) {
        try { onPerfect?.(); } catch {}
      }
      stage.append(
        h("div", { class: perfect ? "nxw-banner nxw-perfect" : "nxw-banner", role: "status", "aria-live": "polite" },
          h("b", { text: `Score ${score} / ${spec.questions.length}` }),
          h("div", { class: "nxw-sub", text: perfect ? "Perfect — every answer correct." : "Answers you missed are in the recap below." }),
        ),
        h("div", { class: "nxw-opts" },
          answers.map((a) =>
            h("div", { class: "nxw-opt", style: { cursor: "default" } },
              h("span", { class: a.right ? "nxw-k nxw-ok" : "nxw-k nxw-bad", text: a.right ? "✓" : "✕" }),
              h("span", {}, h("b", { text: a.q }), h("small", { text: a.right ? a.chosen : `Your answer: ${a.chosen} · correct: ${a.correct}` })),
            ),
          ),
        ),
        h("div", { class: "nxw-row", style: { marginTop: "11px" } },
          sendButton("Send my score", () => `Quiz“${spec.title || ""}” score: ${score}/${spec.questions.length}. ${answers.map((a) => `${a.q}: ${a.right ? "right" : "wrong"}`).join("; ")}`),
        ),
      );
      return;
    }
    const q = spec.questions[index];
    const feedback = h("div");
    const opts = h("div", { class: "nxw-opts" });
    q.options.forEach((option, i) => {
      opts.append(
        h("button", {
          type: "button", class: "nxw-opt",
          onclick(event) {
            const chosen = i;
            const right = q.answer == null ? true : chosen === q.answer;
            for (const [n, node] of [...opts.children].entries()) {
              node.disabled = true;
              if (q.answer != null && n === q.answer) node.classList.add("is-right");
              else if (n === chosen) node.classList.add("is-wrong");
            }
            if (right) score += 1;
            answers.push({ q: q.q, chosen: option.label, right, correct: q.answer != null ? q.options[q.answer].label : option.label });
            feedback.append(
              h("p", { class: right ? "nxw-ok" : "nxw-bad", text: right ? "Correct." : q.answer != null ? `Answer: ${q.options[q.answer].label}` : "Noted." }),
              q.why ? h("p", { class: "nxw-sub", text: q.why }) : null,
              h("div", { class: "nxw-row", style: { marginTop: "8px" } },
                h("button", {
                  type: "button",
                  class: "nxw-btn",
                  text: index + 1 >= spec.questions.length ? "Finish quiz" : "Next question",
                  onclick: () => { index += 1; paint(); },
                }),
              ),
            );
          },
        },
          h("span", { class: "nxw-k", text: String.fromCharCode(65 + i) }),
          h("span", {}, h("b", { text: option.label })),
        ),
      );
    });
    stage.append(
      h("p", { class: "nxw-sub", style: { marginBottom: "6px", text: `${index + 1} of ${spec.questions.length}` } }),
      h("p", { class: "nxw-q", text: q.q }),
      opts,
      feedback,
    );
  };
  paint();
  const strip = h("div", { class: "nxw-steps" });
  const paintStrip = () => {
    strip.replaceChildren(...kids([
      h("div", { class: "nxw-dots" }, spec.questions.map((_, i) => h("i", { class: i < index ? "on" : "" }))),
      h("span", { text: `${Math.min(index + 1, spec.questions.length)}/${spec.questions.length}` }),
    ]));
  };
  paintStrip();
  body.append(strip);
  body.addEventListener("click", paintStrip);
  return body;
}

/* A full-marks quiz throws confetti over the card once. Canvas only, one shot,
   removed when it lands, and silent when the DOM or the person asks for less
   motion — the "Perfect" banner carries the news either way. */
const CONFETTI = ["#4fe3ff", "#2bdfb4", "#6f9bff", "#ffc061", "#ff7d8a", "#a78bfa"];
function perfectConfetti(card) {
  if (!card || !card.ownerDocument) return;
  card.classList.add("nxw-perfect");
  const doc = card.ownerDocument;
  const view = doc.defaultView;
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!view || typeof view.requestAnimationFrame !== "function" || typeof doc.createElement !== "function") return;
  const box = typeof card.getBoundingClientRect === "function" ? card.getBoundingClientRect() : null;
  const width = Math.round(box?.width || 0);
  const height = Math.round(box?.height || 0);
  if (width < 40 || height < 40) return;
  const canvas = doc.createElement("canvas");
  canvas.className = "nxw-confetti";
  canvas.setAttribute("aria-hidden", "true");
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  card.append(canvas);
  let ctx = null;
  try { ctx = canvas.getContext("2d"); } catch { ctx = null; }
  if (!ctx) { canvas.remove(); return; }
  const count = Math.min(180, Math.round(width / 3));
  const pieces = Array.from({ length: count }, (_, i) => ({
    x: width / 2 + (Math.random() - 0.5) * width * 0.4,
    y: height * 0.42 + (Math.random() - 0.5) * 20,
    vx: (Math.random() - 0.5) * 9.5,
    vy: -4 - Math.random() * 9,
    size: 3 + Math.random() * 5,
    angle: Math.random() * Math.PI,
    spin: (Math.random() - 0.5) * 0.34,
    colour: CONFETTI[i % CONFETTI.length],
    life: 1,
  }));
  const started = view.performance?.now?.() ?? Date.now();
  let frame = 0;
  const tick = () => {
    const now = view.performance?.now?.() ?? Date.now();
    const elapsed = now - started;
    ctx.clearRect(0, 0, width, height);
    for (const p of pieces) {
      p.vy += 0.28;
      p.vx *= 0.995;
      p.x += p.vx;
      p.y += p.vy;
      p.angle += p.spin;
      p.life = Math.max(0, 1 - elapsed / 2600);
      if (p.life <= 0) continue;
      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = p.colour;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    frame += 1;
    if (elapsed < 2600) view.requestAnimationFrame(tick);
    else canvas.remove();
  };
  view.requestAnimationFrame(tick);
}

function quizShell(spec, extra) {
  let card = null;
  const body = quizBody(spec, () => perfectConfetti(card));
  card = extra ? shell(spec, h("div", {}, extra, body)) : shell(spec, body);
  return card;
}
R.quiz = (spec) => quizShell(spec, null);
R.quizfile = (spec) =>
  quizShell(spec, spec.source ? h("div", { class: "nxw-banner", text: `Generated from ${spec.source}` }) : null);

/* A calculator has to compute, so it needs an expression evaluator — never
   eval() or new Function(), which would run whatever the model wrote. This is a
   recursive-descent parser over numbers, input names, + - * / % ^, parentheses
   and a short function list. Anything it does not understand throws, and the
   renderer shows "—" instead of a wrong number. */
const CALC_FUNCTIONS = {
  min: (...values) => Math.min(...values),
  max: (...values) => Math.max(...values),
  abs: (value) => Math.abs(value),
  round: (value, places = 0) => { const factor = 10 ** places; return Math.round(value * factor) / factor; },
  floor: (value) => Math.floor(value),
  ceil: (value) => Math.ceil(value),
  sqrt: (value) => Math.sqrt(Math.max(0, value)),
  pow: (base, exponent) => Math.pow(base, exponent),
};
export function evaluateExpression(source, vars = Object.create(null)) {
  const text = String(source == null ? "" : source);
  let at = 0;
  const bad = () => { throw new Error("invalid formula"); };
  const space = () => { while (at < text.length && /\s/.test(text[at])) at += 1; };
  const primary = () => {
    space();
    if (text[at] === "(") {
      at += 1;
      const value = expression();
      space();
      if (text[at] !== ")") bad();
      at += 1;
      return value;
    }
    const digits = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(text.slice(at));
    if (digits) { at += digits[0].length; return Number(digits[0]); }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(at));
    if (name) {
      at += name[0].length;
      space();
      if (text[at] === "(") {
        const fn = CALC_FUNCTIONS[name[0]];
        if (typeof fn !== "function") bad();
        at += 1;
        const args = [];
        space();
        if (text[at] !== ")") {
          for (;;) {
            args.push(expression());
            space();
            if (text[at] === ",") { at += 1; continue; }
            break;
          }
        }
        space();
        if (text[at] !== ")") bad();
        at += 1;
        const value = fn(...args);
        if (!Number.isFinite(value)) bad();
        return value;
      }
      const value = vars[name[0]];
      if (typeof value !== "number" || !Number.isFinite(value)) bad();
      return value;
    }
    return bad();
  };
  const power = () => {
    const base = primary();
    space();
    if (text[at] === "^") { at += 1; return Math.pow(base, unary()); }
    return base;
  };
  const unary = () => {
    space();
    if (text[at] === "-") { at += 1; return -unary(); }
    if (text[at] === "+") { at += 1; return unary(); }
    return power();
  };
  const term = () => {
    let value = unary();
    for (;;) {
      space();
      const op = text[at];
      if (op !== "*" && op !== "/" && op !== "%") break;
      at += 1;
      const right = unary();
      value = op === "*" ? value * right : op === "/" ? value / right : value % right;
    }
    return value;
  };
  const expression = () => {
    let value = term();
    for (;;) {
      space();
      const op = text[at];
      if (op !== "+" && op !== "-") break;
      at += 1;
      const right = term();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  };
  const value = expression();
  space();
  if (at !== text.length || !Number.isFinite(value)) bad();
  return value;
}

const formatNumber = (value, decimals = 0) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const fixed = value.toFixed(Math.min(4, Math.max(0, decimals)));
  const trimmed = fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;
  return Number(trimmed).toLocaleString("en-US", { maximumFractionDigits: 4 });
};

R.calculator = (spec) => {
  const readers = new Map();
  const fields = h("div", { class: "nxw-calc-grid" });
  const results = h("div", { class: "nxw-calc-out" });
  const bars = h("div", { class: "nxw-calc-bars" });
  const repaint = () => {
    const vars = Object.create(null);
    for (const [key, read] of readers) vars[key] = read();
    results.replaceChildren(...spec.outputs.map((output) => {
      let value = null;
      let failed = false;
      try { value = evaluateExpression(output.formula, vars); } catch { failed = true; }
      return h("div", { class: failed ? "nxw-calc-line is-error" : "nxw-calc-line" },
        h("small", { text: output.label }),
        h("b", { text: value == null ? "—" : `${formatNumber(value, output.decimals)}${output.unit ? ` ${output.unit}` : ""}` }),
      );
    }));
    const rows = (spec.breakdown || []).map((row) => {
      let value = null;
      try { value = evaluateExpression(row.formula, vars); } catch { value = null; }
      return { label: row.label, value };
    });
    if (!rows.length) { bars.replaceChildren(); return; }
    const peak = Math.max(...rows.map((row) => Math.abs(row.value ?? 0)), 1);
    bars.replaceChildren(...rows.map((row) => {
      const share = Math.max(0, Math.min(100, (Math.abs(row.value ?? 0) / peak) * 100));
      return h("div", { class: "nxw-calc-bar" },
        h("small", { text: row.label }),
        h("i", { style: { width: `${share}%` } }),
        h("b", { text: row.value == null ? "—" : formatNumber(row.value, 0) }),
      );
    }));
  };

  for (const input of spec.inputs) {
    const id = `nxw-calc-${input.key}-${Math.random().toString(36).slice(2, 7)}`;
    if (input.type === "slider") {
      const range = h("input", { type: "range", id, min: input.min, max: input.max, step: input.step, value: input.value });
      const readout = h("b", { class: "nxw-calc-read", text: `${formatNumber(Number(input.value))}${input.unit ? ` ${input.unit}` : ""}` });
      range.oninput = () => {
        readout.textContent = `${formatNumber(Number(range.value))}${input.unit ? ` ${input.unit}` : ""}`;
        repaint();
      };
      readers.set(input.key, () => Number(range.value));
      fields.append(h("label", { class: "nxw-calc-field", for: id }, h("small", { text: input.label }), h("span", {}, range, readout)));
    } else if (input.type === "number") {
      const box = h("input", { type: "number", id, value: input.value, step: input.step });
      if (input.min != null) box.setAttribute("min", String(input.min));
      if (input.max != null) box.setAttribute("max", String(input.max));
      box.oninput = () => repaint();
      readers.set(input.key, () => (Number.isFinite(Number(box.value)) && String(box.value).trim() !== "" ? Number(box.value) : NaN));
      fields.append(h("label", { class: "nxw-calc-field", for: id }, h("small", { text: input.label }), h("span", {}, box, input.unit ? h("b", { class: "nxw-calc-read", text: input.unit }) : null)));
    } else if (input.type === "select") {
      // state lives here, not in the DOM property: the value is always a real
      // number the formulas can use, on every engine that renders this card
      let current = input.value;
      const select = h("select", { id },
        input.options.map((option) => h("option", {
          value: String(option.value),
          text: option.label,
          ...(option.value === current ? { selected: "selected" } : {}),
        })),
      );
      select.onchange = () => {
        const index = typeof select.selectedIndex === "number" ? select.selectedIndex : -1;
        const picked = input.options[index] || input.options.find((option) => String(option.value) === String(select.value));
        current = picked ? picked.value : input.options[0].value;
        repaint();
      };
      readers.set(input.key, () => current);
      fields.append(h("label", { class: "nxw-calc-field", for: id }, h("small", { text: input.label }), h("span", {}, select)));
    } else {
      const toggle = h("button", { type: "button", class: "nxw-calc-toggle", id, text: input.value ? "On" : "Off", "aria-pressed": input.value ? "true" : "false" });
      let state = input.value ? 1 : 0;
      toggle.onclick = () => {
        state = state ? 0 : 1;
        toggle.textContent = state ? "On" : "Off";
        toggle.setAttribute("aria-pressed", state ? "true" : "false");
        repaint();
      };
      readers.set(input.key, () => state);
      fields.append(h("label", { class: "nxw-calc-field", for: id }, h("small", { text: input.label }), h("span", {}, toggle)));
    }
  }
  repaint();
  return shell(spec, h("div", {}, fields, results, bars));
};

/* dashboard: metrics, a trend, and a table in one card. The integrity rule is
   in the renderer, not just the prompt — a delta is only shown against a
   stated baseline, and when there is none the card says so instead of
   implying a comparison nobody made. */
R.dashboard = (spec) => {
  const kpis = h("div", { class: "nxw-kpis" });
  for (const kpi of spec.kpis || []) {
    let note = null;
    if (typeof kpi.delta === "number" && Number.isFinite(kpi.delta)) {
      const up = kpi.delta >= 0;
      note = kpi.baseline
        ? h("small", { class: up ? "nxw-kpi-delta up" : "nxw-kpi-delta down", text: `${up ? "+" : ""}${formatNumber(kpi.delta, 2)} ${kpi.baseline}` })
        : h("small", { class: "nxw-kpi-delta muted", text: `${up ? "+" : ""}${formatNumber(kpi.delta, 2)} — no baseline given` });
    }
    kpis.append(h("div", { class: "nxw-kpi" },
      h("small", { text: kpi.label }),
      h("b", { text: `${formatNumber(kpi.value, 0)}${kpi.unit ? ` ${kpi.unit}` : ""}` }),
      note,
    ));
  }
  let trend = null;
  if (spec.trend && spec.trend.values.length >= 2) {
    const values = spec.trend.values;
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const span = hi - lo || 1;
    const w = 300;
    const ht = 76;
    const step = w / (values.length - 1);
    const points = values.map((value, i) => [i * step, ht - 8 - ((value - lo) / span) * (ht - 18)]);
    const line = points.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
    trend = h("div", { class: "nxw-spark" },
      h("small", { text: spec.trend.label || "Trend" }),
      s("svg", { viewBox: `0 0 ${w} ${ht}`, preserveAspectRatio: "none", class: "nxw-spark-svg", role: "img", "aria-label": `${spec.trend.label || "Trend"} line, ${values.length} points` },
        s("path", { d: `M0 ${ht} ${line} L${w} ${ht} Z`, class: "nxw-spark-area" }),
        s("path", { d: line, class: "nxw-spark-line" }),
        ...values.map((value, i) => s("circle", { cx: points[i][0].toFixed(1), cy: points[i][1].toFixed(1), r: 2.2, class: "nxw-spark-dot" },
          s("title", {}, `${spec.trend.categories?.[i] ? `${spec.trend.categories[i]}: ` : ""}${formatNumber(value, 2)}`),
        )),
      ),
    );
  }
  let table = null;
  if (spec.table) {
    table = h("div", { class: "nxw-scroll nxw-dash-table" },
      h("table", { class: "nxw-table" },
        h("thead", {}, h("tr", {}, spec.table.columns.map((column) => h("th", { text: column })))),
        h("tbody", {}, spec.table.rows.map((row) => h("tr", {}, row.map((cell) => h("td", { text: cell }))))),
      ),
    );
  }
  return shell(spec, h("div", {}, kids([kpis.childElementCount ? kpis : null, trend, table])));
};

R.pick = (spec) => {
  const grid = h("div", { class: "nxw-grid" });
  const rows = [];
  spec.options.forEach((option) => {
    const node = h("button", { type: "button", class: "nxw-card" },
      h("div", { class: "nxw-thumb" }, option.image ? h("img", { src: option.image, alt: "", loading: "lazy" }) : option.label.slice(0, 1).toUpperCase()),
      h("b", { text: option.label }),
      option.detail ? h("small", { text: option.detail }) : null,
    );
    node.onclick = () => {
      for (const other of grid.children) other.classList.remove("is-picked");
      node.classList.add("is-picked");
      send(`Chose “${option.label}”${spec.title ? ` for ${spec.title}` : ""}`);
    };
    grid.append(node);
  });
  return shell(spec, grid);
};

R.form = (spec) => {
  const fields = h("div");
  const inputs = new Map();
  for (const field of spec.fields) {
    let input;
    if (field.type === "select") {
      input = h("select", {}, field.options.map((o) => h("option", { value: o, text: o })));
    } else if (field.type === "textarea") {
      input = h("textarea", { placeholder: field.placeholder || "" });
    } else {
      input = h("input", { type: field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "time" ? "time" : field.type === "email" ? "email" : "text", placeholder: field.placeholder || "", required: field.required });
    }
    inputs.set(field.name, input);
    fields.append(h("div", { class: "nxw-field" }, h("label", { text: field.label + (field.required ? " *" : "") }), input));
  }
  const submit = h("button", { type: "button", class: "nxw-btn primary", text: spec.submitLabel });
  submit.onclick = () => {
    const lines = [];
    for (const field of spec.fields) {
      const value = String(inputs.get(field.name)?.value || "").trim();
      if (!value && field.required) {
        inputs.get(field.name)?.focus();
        submit.textContent = `${field.label} is required`;
        setTimeout(() => (submit.textContent = spec.submitLabel), 1600);
        return;
      }
      if (value) lines.push(`${field.label}: ${value}`);
    }
    if (!lines.length) return;
    submit.disabled = true;
    submit.textContent = "Sent";
    send(`${spec.title ? spec.title + "\n" : ""}${lines.join("\n")}`);
  };
  return shell(spec, h("form", { onsubmit: (e) => e.preventDefault() }, fields, h("div", { class: "nxw-row end" }, submit)));
};

R.rating = (spec) => {
  const stars = h("div", { class: "nxw-stars" });
  let value = 0;
  for (let i = 1; i <= (spec.scale || 5); i += 1) {
    const star = h("button", { type: "button", class: "nxw-star", text: String(i), "aria-label": `${i} of ${spec.scale || 5}` });
    star.onclick = () => {
      value = i;
      [...stars.children].forEach((node, index) => node.classList.toggle("is-on", index < value));
    };
    stars.append(star);
  }
  const comment = h("input", { type: "text", placeholder: "Add a note (optional)", style: { marginTop: "10px" } });
  const labels = spec.labels
    ? h("div", { class: "nxw-row", style: { justifyContent: "space-between", marginTop: "7px" } },
        h("span", { class: "nxw-sub", text: spec.labels.low || "" }),
        h("span", { class: "nxw-sub", text: spec.labels.high || "" }))
    : null;
  return shell(spec, h("div", {},
    stars, labels,
    comment,
    h("div", { class: "nxw-row", style: { marginTop: "10px" } },
      sendButton("Send rating", () => (value ? `Rating ${value}/${spec.scale || 5}${comment.value.trim() ? ` — ${comment.value.trim()}` : ""}${spec.title ? ` (${spec.title})` : ""}` : "")),
    ),
  ));
};

R.flashcards = (spec) => {
  let index = 0;
  let flipped = false;
  const card = h("div", { class: "nxw-flip", tabindex: "0" });
  const counter = h("span", { class: "nxw-sub" });
  const paint = () => {
    const item = spec.cards[index];
    card.replaceChildren(
      h("small", { text: flipped ? "Answer" : "Question" }),
      h("div", { text: flipped ? item.back : item.front }),
    );
    counter.textContent = `${index + 1} / ${spec.cards.length}`;
  };
  card.onclick = () => { flipped = !flipped; paint(); };
  card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flipped = !flipped; paint(); } });
  const move = (delta) => { index = Math.min(spec.cards.length - 1, Math.max(0, index + delta)); flipped = false; paint(); };
  paint();
  return shell(spec, h("div", {},
    card,
    h("div", { class: "nxw-row", style: { marginTop: "10px" } },
      h("button", { type: "button", class: "nxw-btn", text: "← Prev", onclick: () => move(-1) }),
      h("button", { type: "button", class: "nxw-btn", text: "Flip", onclick: () => { flipped = !flipped; paint(); } }),
      h("button", { type: "button", class: "nxw-btn", text: "Next →", onclick: () => move(1) }),
      h("span", { style: { flex: "1" } }),
      counter,
    ),
  ));
};

R.tutor = (spec) => {
  let revealed = 0;
  const list = h("div");
  const paint = () => {
    list.replaceChildren(...kids([
      ...spec.steps.slice(0, revealed).map((step, i) =>
        h("div", { class: "nxw-tl-item", style: { paddingBottom: "9px" } },
          h("small", { text: `Hint ${i + 1}` }),
          h("p", { style: { color: "inherit", marginTop: "2px" }, text: step.hint }),
          step.detail ? h("p", { class: "nxw-sub", text: step.detail }) : null,
        ),
      ),
      revealed >= spec.steps.length && spec.answer
        ? h("div", { class: "nxw-banner", style: { marginTop: "4px" } }, h("b", { text: "Answer: " }), spec.answer)
        : null,
    ]));
  };
  paint();
  return shell(spec, h("div", {},
    spec.question ? h("p", { class: "nxw-q", text: spec.question }) : null,
    h("div", { class: "nxw-tl" }, list),
    h("div", { class: "nxw-row", style: { marginTop: "11px" } },
      h("button", {
        type: "button", class: "nxw-btn", text: "Reveal hint",
        onclick(event) {
          revealed = Math.min(spec.steps.length, revealed + 1);
          paint();
          if (revealed >= spec.steps.length) event.currentTarget.disabled = true;
        },
      }),
      spec.answer ? h("button", { type: "button", class: "nxw-btn", text: "Show answer", onclick: (e) => { revealed = spec.steps.length; paint(); e.currentTarget.disabled = true; } }) : null,
    ),
  ));
};

R.timeline = (spec) =>
  shell(spec, h("div", { class: "nxw-tl" },
    spec.events.map((event) =>
      h("div", { class: "nxw-tl-item" },
        event.when ? h("small", { text: event.when }) : null,
        h("b", { text: event.title }),
        event.detail ? h("p", { text: event.detail }) : null,
      ),
    ),
  ));

R.conceptmap = (spec) => {
  const size = 460;
  const width = Math.max(300, Math.min(size, 84 * Math.ceil(Math.sqrt(spec.nodes.length * 2.2))));
  const cx = width / 2;
  const cy = width / 2;
  const radius = width / 2 - 58;
  const points = spec.nodes.map((node, i) => {
    const angle = (i / spec.nodes.length) * Math.PI * 2 - Math.PI / 2;
    return { ...node, x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
  const byId = new Map(points.map((p) => [p.id, p]));
  const svg = s("svg", { viewBox: `0 0 ${width} ${width}`, width: "100%", height: "auto", role: "img" });
  for (const edge of spec.edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) continue;
    svg.append(s("line", { x1: from.x, y1: from.y, x2: to.x, y2: to.y, stroke: "var(--nxw-line)", "stroke-width": 1.2 }));
    if (edge.label) {
      svg.append(s("text", {
        x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - 4, fill: "var(--nxw-fg2)",
        "font-size": 9, "text-anchor": "middle",
      }, edge.label.slice(0, 18)));
    }
  }
  for (const point of points) {
    const group = s("g", { class: "nxw-node" });
    group.append(
      s("circle", { cx: point.x, cy: point.y, r: 26, fill: "var(--nxw-soft)", stroke: "var(--nxw-line)" }),
      s("text", {
        x: point.x, y: point.y + 3, fill: "var(--nxw-fg)", "font-size": 9.5, "text-anchor": "middle",
      }, point.label.length > 16 ? `${point.label.slice(0, 15)}…` : point.label),
    );
    group.style.cursor = "pointer";
    group.addEventListener("click", () => {
      for (const other of svg.querySelectorAll(".nxw-node circle")) other.setAttribute("stroke", "var(--nxw-line)");
      const linked = new Set([point.id]);
      for (const edge of spec.edges) {
        if (edge.from === point.id) linked.add(edge.to);
        if (edge.to === point.id) linked.add(edge.from);
      }
      for (const p of points) {
        if (!linked.has(p.id)) continue;
        const circle = [...svg.querySelectorAll(".nxw-node")].find((g) => g.dataset.id === p.id)?.querySelector("circle");
        circle?.setAttribute("stroke", "var(--nxw-fg)");
      }
      detail.textContent = `${point.label} — ${linked.size - 1} connection${linked.size === 2 ? "" : "s"}`;
    });
    group.dataset.id = point.id;
    svg.append(group);
  }
  const detail = h("p", { class: "nxw-sub", text: "Tap a node to trace its connections." });
  return shell(spec, h("div", {}, h("div", { style: { display: "grid", placeItems: "center" } }, svg), detail));
};

/* chart: twenty kinds drawn by the offline engine in charts.mjs */
R.chart = (spec) => {
  ensureChartStyles();
  const figure = chartFigure(spec);
  const { head, rows } = chartTable(spec);
  const table = h("div", { class: "nxw-scroll nxw-hidden" },
    h("table", { class: "nxw-table" },
      h("thead", {}, h("tr", {}, head.map((cell) => h("th", { text: cell })))),
      h("tbody", {}, rows.map((row) =>
        h("tr", {}, row.map((cell, index) => h("td", { class: index ? "nxw-num" : "", text: cell })))),
      ),
    ),
  );
  const toggle = h("button", { type: "button", class: "nxw-btn", text: "Table" });
  let showingTable = false;
  toggle.onclick = () => {
    showingTable = !showingTable;
    table.classList.toggle("nxw-hidden", !showingTable);
    if (figure) figure.classList.toggle("nxw-hidden", showingTable);
    toggle.textContent = showingTable ? "Chart" : "Table";
  };
  const body = h("div", {},
    figure,
    table,
    h("div", { class: "nxw-row", style: { justifyContent: "space-between", alignItems: "center", marginTop: "9px" } },
      h("span", { class: "nxw-sub", style: { margin: "0" }, text: `${rows.length} ${rows.length === 1 ? "row" : "rows"} of data` }),
      toggle,
    ),
  );
  const card = shell(spec, body, { tag: kindLabel(spec.kind) });
  card.classList.add("nxw-chart");
  if (spec.palette) card.dataset.palette = spec.palette;
  // paper charts sit on a paper card, or a light plot floats on dark glass
  if (spec.surface === "light") card.dataset.surface = "light";
  return card;
};

/* compare: the same table logic in read-only form. A column header sorts rows
   (ascending → descending → as given), and any cell whose value differs from
   the first column's value is underlined, so a two- or six-column comparison
   shows where it actually differs instead of making the reader hunt. */
R.compare = (spec) => {
  const columns = spec.columns;
  const tbody = h("tbody");
  const sort = { col: -1, dir: 0 };
  const headRow = h("tr", {}, h("th", { text: "" }));
  const headCells = [];
  const number = (value) => {
    const text = String(value ?? "").trim();
    if (!text) return null;
    const cleaned = text.replace(/[^0-9.eE+-]/g, "").trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };
  const paint = () => {
    const order = spec.rows.map((row, i) => ({ row, i }));
    if (sort.dir) {
      const key = sort.col;
      order.sort((a, b) => {
        const av = key < 0 ? a.row.label : a.row.values[key];
        const bv = key < 0 ? b.row.label : b.row.values[key];
        const an = number(av), bn = number(bv);
        const cmp = an !== null && bn !== null
          ? an - bn
          : String(av ?? "").localeCompare(String(bv ?? ""), undefined, { numeric: true, sensitivity: "base" });
        return (cmp || a.i - b.i) * (sort.dir === 2 ? -1 : 1);
      });
    }
    headCells.forEach((th, index) => {
      if (sort.dir && sort.col === index) th.dataset.dir = String(sort.dir);
      else delete th.dataset.dir;
    });
    tbody.replaceChildren(...order.map(({ row }) => {
      const first = String(row.values[0] ?? "").trim();
      return h("tr", {},
        h("td", { text: row.label }),
        row.values.map((value) => {
          const text = String(value ?? "");
          const differs = text.trim() !== first;
          return h("td", differs ? { class: "nxw-changed", text } : { text });
        }),
      );
    }));
  };
  columns.forEach((column, index) => {
    const button = h("button", { type: "button", class: "nxw-th-btn", text: column.name });
    button.onclick = () => {
      const next = sort.col === index ? (sort.dir + 1) % 3 : 1;
      sort.dir = next;
      sort.col = next === 0 ? -1 : index;
      paint();
    };
    const th = h("th", {}, button);
    headCells.push(th);
    headRow.append(th);
  });
  paint();
  const buttons = h("div", { class: "nxw-row", style: { marginTop: "10px" } },
    columns.map((column) =>
      h("button", {
        type: "button", class: "nxw-btn", text: column.name,
        onclick: () => send(`Chose “${column.name}”${spec.title ? ` in ${spec.title}` : ""}`),
      }),
    ),
  );
  return shell(spec, h("div", {},
    h("div", { class: "nxw-scroll" }, h("table", { class: "nxw-table" }, h("thead", {}, headRow), tbody)),
    buttons,
  ));
};

R.sheet = (spec) => {
  const columns = spec.columns;
  const table = h("table", { class: "nxw-table" });
  const tbody = h("tbody");
  const sort = { col: -1, dir: 0 };
  const cell = (tr, col) => tr.children[col]?.querySelector("input")?.value ?? "";
  const numeric = (value) => {
    const text = String(value ?? "").trim();
    if (!text) return null;
    const cleaned = text.replace(/[^0-9.eE+-]/g, "").trim();
    if (!cleaned) return null;               // a word is not a zero
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };
  const rows = () => [...tbody.children];
  const visible = () => rows().filter((tr) => !tr.classList.contains("nxw-hidden"));

  const sum = h("span", { class: "nxw-sub" });
  const empty = h("p", { class: "nxw-empty nxw-hidden", text: "" });
  const filter = h("input", { class: "nxw-filter", type: "search", placeholder: "Filter rows", "aria-label": "Filter rows" });

  const recalc = () => {
    const shown = visible();
    const totals = columns.map((_, col) =>
      shown.reduce((total, tr) => {
        const value = numeric(cell(tr, col));
        return value === null ? total : total + value;
      }, 0),
    );
    const counts = filter.value.trim() ? `${shown.length} of ${rows().length} rows` : "";
    // only columns that actually hold numbers get a total, so a text column
    // never reports a meaningless "Item: 0"
    const numericColumns = columns.filter((_, col) => shown.some((tr) => numeric(cell(tr, col)) !== null));
    const parts = numericColumns.map((name, i) => `${name}: ${Math.round(totals[columns.indexOf(name)] * 100) / 100}`).join(" · ");
    sum.textContent = [counts, parts].filter(Boolean).join(" · ");
  };

  const applyFilter = () => {
    const query = filter.value.trim().toLowerCase();
    for (const tr of rows()) {
      const hit = !query || [...tr.querySelectorAll("input")].some((input) => input.value.toLowerCase().includes(query));
      tr.classList.toggle("nxw-hidden", !hit);
    }
    const none = query && !visible().length;
    empty.textContent = none ? `No rows match “${filter.value.trim()}”.` : "";
    empty.classList.toggle("nxw-hidden", !none);
    recalc();
  };

  const headCells = [];
  const paintHead = () => {
    headCells.forEach((th, index) => {
      if (sort.dir && sort.col === index) th.dataset.dir = String(sort.dir);
      else delete th.dataset.dir;
    });
  };
  const entered = (tr) => Number(tr.dataset.i || 0);
  const applyOrder = () => {
    const list = rows().map((tr) => ({ tr }));
    if (sort.dir && sort.col >= 0) {
      const col = sort.col;
      list.sort((a, b) => {
        const av = cell(a.tr, col), bv = cell(b.tr, col);
        const an = numeric(av), bn = numeric(bv);
        const cmp = an !== null && bn !== null
          ? an - bn
          : String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: "base" });
        return (cmp || entered(a.tr) - entered(b.tr)) * (sort.dir === 2 ? -1 : 1);
      });
    } else {
      // sorting off means the rows go back to the order they were entered in
      list.sort((a, b) => entered(a.tr) - entered(b.tr));
    }
    for (const { tr } of list) tbody.append(tr); // moving a node keeps its values
    paintHead();
    applyFilter();
  };

  let seq = 0;
  const addRowNode = (row = []) => {
    const tr = h("tr");
    tr.dataset.i = String(seq++);
    columns.forEach((_, col) => {
      const input = h("input", {
        value: row[col] == null ? "" : row[col],
        "aria-label": `${columns[col]} row ${tbody.children.length + 1}`,
        style: { width: "100%", border: "0", background: "transparent", color: "inherit", font: "inherit", fontSize: "12.5px" },
      });
      input.addEventListener("input", () => {
        if (sort.dir || filter.value.trim()) applyOrder();
        else recalc();
      });
      tr.append(h("td", {}, input));
    });
    tbody.append(tr);
  };

  const headRow = h("tr");
  columns.forEach((name, col) => {
    const button = h("button", { type: "button", class: "nxw-th-btn", text: name });
    button.onclick = () => {
      const next = sort.col === col ? (sort.dir + 1) % 3 : 1;
      sort.dir = next;
      sort.col = next === 0 ? -1 : col;
      applyOrder();
    };
    const th = h("th", {}, button);
    headCells.push(th);
    headRow.append(th);
  });
  table.append(h("thead", {}, headRow), tbody);

  spec.rows.forEach((row) => addRowNode(row));

  const addRow = h("button", { type: "button", class: "nxw-btn", text: "+ Row" });
  addRow.onclick = () => { addRowNode([]); applyOrder(); };

  filter.addEventListener("input", applyFilter);
  recalc();

  return shell(spec, h("div", {},
    h("div", { class: "nxw-scroll" }, table),
    empty,
    h("div", { class: "nxw-row", style: { marginTop: "9px" } },
      addRow,
      filter,
      sum,
      h("span", { style: { flex: "1" } }),
      sendButton("Send sheet", () => {
        const lines = [columns.join(",")];
        for (const tr of visible()) {
          const values = columns.map((_, col) => cell(tr, col));
          if (values.some((v) => String(v || "").trim())) lines.push(values.map((v) => String(v ?? "").replaceAll(",", " ")).join(","));
        }
        return `Sheet${spec.title ? ` (${spec.title})` : ""}:\n${lines.join("\n")}`;
      }),
    ),
  ));
};

/* ───────────── flowchart: layered layout, orthogonal edges, no library ───────────── */

let FC_SEQ = 0;

// Longest-path layering. Cycles are found first and their back edges ignored
// while layering, so a loop still renders instead of hanging the layout.
function fcLayers(nodes, edges) {
  const at = new Map(nodes.map((node, i) => [node.id, i]));
  const out = nodes.map(() => []);
  for (const edge of edges) out[at.get(edge.from)].push(at.get(edge.to));
  const state = nodes.map(() => 0);
  const back = new Set();
  for (let start = 0; start < nodes.length; start += 1) {
    if (state[start] !== 0) continue;
    state[start] = 1;
    const stack = [[start, 0]];
    while (stack.length) {
      const frame = stack[stack.length - 1];
      if (frame[1] >= out[frame[0]].length) {
        state[frame[0]] = 2;
        stack.pop();
        continue;
      }
      const next = out[frame[0]][frame[1]];
      frame[1] += 1;
      if (state[next] === 1) back.add(`${frame[0]}>${next}`);
      else if (state[next] === 0) {
        state[next] = 1;
        stack.push([next, 0]);
      }
    }
  }
  const forward = edges.filter((edge) => !back.has(`${at.get(edge.from)}>${at.get(edge.to)}`));
  const indegree = nodes.map(() => 0);
  for (const edge of forward) indegree[at.get(edge.to)] += 1;
  const layer = nodes.map(() => 0);
  const queue = nodes.map((_, i) => i).filter((i) => indegree[i] === 0);
  while (queue.length) {
    const from = queue.shift();
    for (const edge of forward) {
      if (at.get(edge.from) !== from) continue;
      const to = at.get(edge.to);
      if (layer[from] + 1 > layer[to]) layer[to] = layer[from] + 1;
      indegree[to] -= 1;
      if (indegree[to] === 0) queue.push(to);
    }
  }
  return { layer, at };
}

function fcWrap(text, max = 20) {
  const lines = [];
  let line = "";
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > max && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 2).map((l) => (l.length > max + 2 ? `${l.slice(0, max + 1)}…` : l));
}

R.flowchart = (spec) => {
  const { layer, at } = fcLayers(spec.nodes, spec.edges);
  const PAD_X = 44;
  const PAD_Y = 34;
  const GAP_X = 58;
  const GAP_Y = 20;
  const boxes = spec.nodes.map((node) => {
    const lines = fcWrap(node.label);
    const width = Math.min(210, Math.max(104, Math.max(...lines.map((l) => l.length)) * 6.9 + 26));
    const height = (node.shape === "decision" ? 56 : 46) + (lines.length > 1 ? 9 : 0) + (node.detail ? 10 : 0);
    return { node, lines, width, height, layer: layer[at.get(node.id)] };
  });
  const count = Math.max(...boxes.map((box) => box.layer)) + 1;
  const columns = Array.from({ length: count }, () => []);
  for (const box of boxes) columns[box.layer].push(box);
  const colWidth = columns.map((col) => Math.max(...col.map((box) => box.width)));
  const colX = [];
  let cursorX = PAD_X;
  for (let i = 0; i < count; i += 1) {
    colX[i] = cursorX;
    cursorX += colWidth[i] + GAP_X;
  }
  const colHeight = columns.map((col) => col.reduce((sum, box) => sum + box.height, 0) + GAP_Y * (col.length - 1));
  const stackHeight = Math.max(...colHeight);
  for (const box of boxes) {
    let y = PAD_Y + (stackHeight - colHeight[box.layer]) / 2;
    for (const other of columns[box.layer]) {
      if (other === box) break;
      y += other.height + GAP_Y;
    }
    box.x = colX[box.layer] + (colWidth[box.layer] - box.width) / 2;
    box.y = y;
  }
  const width = Math.round(colX[count - 1] + colWidth[count - 1] + PAD_X + 10);
  const gutterRight = (l) => colX[l] + colWidth[l] + GAP_X / 2;
  const gutterLeft = (l) => (l === 0 ? PAD_X - GAP_X / 2 : gutterRight(l - 1));
  const topChannel = PAD_Y - 18;
  const bottomChannel = PAD_Y + stackHeight + 24;
  const height = Math.round(bottomChannel + 24);
  const boxById = new Map(boxes.map((box) => [box.node.id, box]));

  FC_SEQ += 1;
  const arrow = `nxw-fc-arrow-${FC_SEQ}`;
  const svg = s("svg", {
    viewBox: `0 0 ${width} ${height}`,
    width: "100%",
    height: "auto",
    role: "img",
    "aria-label": spec.title ? `Diagram: ${spec.title}` : "Diagram",
    class: "nxw-fc",
  });
  const defs = s("defs", {});
  const marker = s("marker", {
    id: arrow, viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse",
  });
  marker.append(s("path", { d: "M0 1 L7 4 L0 7 z", fill: "var(--nxw-fg2)" }));
  defs.append(marker);
  svg.append(defs);

  const edgeLayer = s("g", { class: "nxw-fc-edges" });
  const nodeLayer = s("g", { class: "nxw-fc-nodes" });
  svg.append(edgeLayer, nodeLayer);

  const route = (from, to, edge) => {
    const start = { x: from.x + from.width, y: from.y + from.height / 2 };
    const end = { x: to.x, y: to.y + to.height / 2 };
    const points = [start];
    if (to.layer === from.layer + 1) {
      const gutter = gutterRight(from.layer);
      points.push({ x: gutter, y: start.y }, { x: gutter, y: end.y });
    } else {
      const channel = to.layer > from.layer ? topChannel : bottomChannel;
      points.push(
        { x: gutterRight(from.layer), y: start.y },
        { x: gutterRight(from.layer), y: channel },
        { x: gutterLeft(to.layer), y: channel },
        { x: gutterLeft(to.layer), y: end.y },
      );
    }
    points.push(end);
    const clean = points.filter((point, i) => i === 0 || point.x !== points[i - 1].x || point.y !== points[i - 1].y);
    const d = clean.map((point, i) => `${i === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
    edgeLayer.append(s("path", {
      d,
      class: "nxw-fc-edge",
      "marker-end": `url(#${arrow})`,
      "data-from": edge.from,
      "data-to": edge.to,
    }));
    if (edge.label) {
      let best = null;
      for (let i = 1; i < clean.length; i += 1) {
        const a = clean[i - 1];
        const b = clean[i];
        const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
        if (!best || len > best.len) best = { len, a, b };
      }
      if (best) {
        edgeLayer.append(s("text", {
          x: ((best.a.x + best.b.x) / 2).toFixed(1),
          y: ((best.a.y + best.b.y) / 2 - 4).toFixed(1),
          class: "nxw-fc-edge-label",
          "text-anchor": "middle",
          text: edge.label,
        }));
      }
    }
  };
  for (const edge of spec.edges) {
    const from = boxById.get(edge.from);
    const to = boxById.get(edge.to);
    if (from && to) route(from, to, edge);
  }

  for (const box of boxes) {
    const { node } = box;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    // the box travels with the shape, so anything downstream (tests, hit
    // testing, a future exporter) can reason about geometry without parsing paths
    const common = {
      fill: "var(--nxw-soft)", stroke: "var(--nxw-line)", "stroke-width": 1.1,
      "data-id": node.id,
      "data-x": box.x.toFixed(1), "data-y": box.y.toFixed(1),
      "data-w": box.width.toFixed(1), "data-h": box.height.toFixed(1),
    };
    if (node.shape === "decision") {
      nodeLayer.append(s("polygon", {
        ...common,
        points: `${cx.toFixed(1)},${box.y.toFixed(1)} ${(box.x + box.width).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(box.y + box.height).toFixed(1)} ${box.x.toFixed(1)},${cy.toFixed(1)}`,
        class: "nxw-fc-node",
      }));
    } else if (node.shape === "cylinder") {
      const r = Math.min(9, box.width / 5);
      nodeLayer.append(s("path", {
        ...common,
        class: "nxw-fc-node",
        d: `M${box.x.toFixed(1)} ${(box.y + r).toFixed(1)} A ${(box.width / 2).toFixed(1)} ${r.toFixed(1)} 0 0 1 ${(box.x + box.width).toFixed(1)} ${(box.y + r).toFixed(1)} L ${(box.x + box.width).toFixed(1)} ${(box.y + box.height - r).toFixed(1)} A ${(box.width / 2).toFixed(1)} ${r.toFixed(1)} 0 0 1 ${box.x.toFixed(1)} ${(box.y + box.height - r).toFixed(1)} Z`,
      }));
    } else {
      nodeLayer.append(s("rect", {
        ...common,
        class: "nxw-fc-node",
        x: box.x.toFixed(1),
        y: box.y.toFixed(1),
        width: box.width.toFixed(1),
        height: box.height.toFixed(1),
        rx: node.shape === "rect" ? 2 : 11,
      }));
    }
    const textY = cy - ((box.lines.length > 1 ? 7 : 0) + (node.detail ? 5 : 0)) + 3;
    box.lines.forEach((line, i) => {
      nodeLayer.append(s("text", {
        x: cx.toFixed(1),
        y: (textY + i * 12).toFixed(1),
        class: "nxw-fc-node-label",
        "text-anchor": "middle",
        text: line,
      }));
    });
    if (node.detail) {
      nodeLayer.append(s("text", {
        x: cx.toFixed(1),
        y: (cy + box.lines.length * 12 - 2).toFixed(1),
        class: "nxw-fc-node-detail",
        "text-anchor": "middle",
        text: node.detail.length > 30 ? `${node.detail.slice(0, 29)}…` : node.detail,
      }));
    }
  }

  return shell(spec, h("div", { class: "nxw-fc-wrap" }, h("div", { class: "nxw-scroll" }, svg),
    h("p", { class: "nxw-sub", text: "Layered layout, routed edges — schematic, not a drawing tool." })));
};

R.map = (spec) => {
  const lats = spec.points.map((p) => p.lat);
  const lngs = spec.points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const W = 420;
  const H = 210;
  const pad = 26;
  const project = (lat, lng) => ({
    x: pad + ((lng - minLng) / (maxLng - minLng || 1)) * (W - pad * 2),
    y: pad + ((maxLat - lat) / (maxLat - minLat || 1)) * (H - pad * 2),
  });
  // One world, one window onto it. Panning and zooming move the viewBox and
  // nothing else — no CSS transforms, so text stays crisp and the coordinates
  // in the point list still mean what they say.
  const FULL = { x: 0, y: 0, w: W, h: H };
  const view = { ...FULL };
  const MIN_W = W / 7;
  const OVERSCAN = W * 0.4;
  const fit = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

  const svg = s("svg", {
    viewBox: `0 0 ${W} ${H}`, width: "100%", height: "auto", role: "img",
    "aria-label": spec.title || "map", class: "nxw-map",
  });
  svg.style.touchAction = "none";
  const ground = s("g", { class: "nxw-map-ground" });
  // the ground is drawn well past the frame so a pan never reveals an edge
  for (let i = -6; i <= 12; i += 1) {
    ground.append(s("line", { x1: (W / 6) * i, y1: -H, x2: (W / 6) * i, y2: H * 2, stroke: "var(--nxw-line)", "stroke-width": 0.4, opacity: 0.6 }));
    ground.append(s("line", { x1: -W, y1: (H / 6) * i, x2: W * 2, y2: (H / 6) * i, stroke: "var(--nxw-line)", "stroke-width": 0.4, opacity: 0.6 }));
  }
  const dots = s("g", { class: "nxw-map-dots" });
  const labels = s("g", { class: "nxw-map-labels" });
  const shots = spec.points.map((point) => {
    const { x, y } = project(point.lat, point.lng);
    return { point, x, y };
  });
  for (const shot of shots) {
    const dot = s("circle", {
      cx: shot.x.toFixed(1), cy: shot.y.toFixed(1), r: 4.5, fill: "var(--nxw-fg)", class: "nxw-map-dot",
    });
    dot.append(s("title", { text: `${shot.point.name} — ${shot.point.detail || `${shot.point.lat.toFixed(3)}, ${shot.point.lng.toFixed(3)}`}` }));
    shot.dot = dot;
    dots.append(dot);
  }
  svg.append(ground, dots, labels);

  const zoomLabel = h("span", { class: "nxw-sub", text: "1.0×" });
  const zoomBy = (factor) => {
    const box = rectOf();
    zoomAt(factor, box.left + (box.width || W) / 2, box.top + (box.height || H) / 2);
  };
  const zoomOut = h("button", { type: "button", class: "nxw-btn", text: "−", "aria-label": "Zoom out" });
  const zoomIn = h("button", { type: "button", class: "nxw-btn", text: "+", "aria-label": "Zoom in" });
  const reset = h("button", { type: "button", class: "nxw-btn", text: "Reset view" });
  zoomOut.onclick = () => zoomBy(1.6);
  zoomIn.onclick = () => zoomBy(1 / 1.6);
  reset.onclick = () => {
    view.x = FULL.x;
    view.y = FULL.y;
    view.w = FULL.w;
    view.h = FULL.h;
    applyView();
  };

  function rectOf() {
    try {
      const box = svg.getBoundingClientRect?.();
      if (box && box.width > 0) return box;
    } catch {
      /* no layout in this host */
    }
    return { left: 0, top: 0, width: W, height: H };
  }

  function applyView() {
    svg.setAttribute("viewBox", `${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${view.h.toFixed(1)}`);
    const k = view.w / W;
    const radius = Math.max(0.4, 4.5 * k);
    for (const shot of shots) shot.dot.setAttribute("r", radius.toFixed(2));
    // Labels are placed greedily in screen terms, so as the view widens the
    // ones that would collide drop out and the map thins instead of smearing.
    labels.replaceChildren();
    const size = Math.max(4, 10.5 * k);
    const placed = [];
    let shown = 0;
    for (const shot of shots) {
      const name = shot.point.name;
      const boxW = name.length * 5.6 * k;
      const boxH = 13 * k;
      let x = shot.x + 7 * k;
      if (x + boxW > view.x + view.w - 4 * k) x = shot.x - 7 * k - boxW;
      const box = { x, y: shot.y - 12 * k, w: boxW, h: boxH };
      const collides = placed.some((other) => !(
        box.x > other.x + other.w || box.x + box.w < other.x || box.y > other.y + other.h || box.y + box.h < other.y
      ));
      if (collides) continue;
      placed.push(box);
      labels.append(s("text", {
        x: box.x.toFixed(1), y: (box.y + boxH - 3 * k).toFixed(1), class: "nxw-map-label",
        "font-size": size.toFixed(1), text: name,
      }));
      shown += 1;
    }
    svg.dataset.labels = String(shown);
    svg.dataset.zoom = (W / view.w).toFixed(2);
    zoomLabel.textContent = `${(W / view.w).toFixed(1)}×`;
  }

  function clampView() {
    view.w = fit(view.w, MIN_W, FULL.w);
    view.h = view.w * (H / W);
    view.x = fit(view.x, -OVERSCAN, FULL.w + OVERSCAN - view.w);
    view.y = fit(view.y, -OVERSCAN, FULL.h + OVERSCAN - view.h);
    // a viewBox of "-0.0" is technically fine and visually silly
    for (const key of ["x", "y", "w", "h"]) if (Math.abs(view[key]) < 0.05) view[key] = 0;
  }

  function zoomAt(factor, clientX, clientY) {
    const box = rectOf();
    const scale = view.w / (box.width || W);
    const wx = view.x + (clientX - box.left) * scale;
    const wy = view.y + (clientY - box.top) * scale;
    const nextW = fit(view.w * factor, MIN_W, FULL.w);
    if (Math.abs(nextW - view.w) < 0.01) return;
    const ratio = nextW / view.w;
    view.x = wx - (wx - view.x) * ratio;
    view.y = wy - (wy - view.y) * ratio;
    view.w = nextW;
    clampView();
    applyView();
  }

  const pointers = new Map();
  let drag = null;
  let pinch = null;
  svg.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    const id = event.pointerId ?? 1;
    pointers.set(id, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) drag = { x: event.clientX, y: event.clientY, view: { ...view } };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, view: { ...view } };
      drag = null;
    }
    svg.setPointerCapture?.(id);
    svg.classList.add("is-dragging");
  });
  svg.addEventListener("pointermove", (event) => {
    const id = event.pointerId ?? 1;
    if (!pointers.has(id)) return;
    pointers.set(id, { x: event.clientX, y: event.clientY });
    if (pointers.size >= 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      view.x = pinch.view.x;
      view.y = pinch.view.y;
      view.w = pinch.view.w;
      view.h = pinch.view.h;
      zoomAt(pinch.dist / dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    if (!drag) return;
    const box = rectOf();
    const scale = view.w / (box.width || W);
    view.x = drag.view.x - (event.clientX - drag.x) * scale;
    view.y = drag.view.y - (event.clientY - drag.y) * scale;
    clampView();
    applyView();
  });
  const release = (event) => {
    pointers.delete(event.pointerId ?? 1);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      drag = null;
      svg.classList.remove("is-dragging");
    }
  };
  svg.addEventListener("pointerup", release);
  svg.addEventListener("pointercancel", release);
  svg.addEventListener("wheel", (event) => {
    event.preventDefault?.();
    zoomAt(Math.exp((event.deltaY || 0) * 0.0018), event.clientX ?? 0, event.clientY ?? 0);
  }, { passive: false });

  const list = h("div", { class: "nxw-opts", style: { marginTop: "9px" } });
  for (const point of spec.points) {
    list.append(
      h("div", { class: "nxw-opt", style: { cursor: "default" } },
        h("span", { class: "nxw-k", text: "•" }),
        h("span", {}, h("b", { text: point.name }), h("small", { text: point.detail || `${point.lat.toFixed(3)}, ${point.lng.toFixed(3)}` })),
        h("a", {
          class: "nxw-sub", href: `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=12/${point.lat}/${point.lng}`,
          target: "_blank", rel: "noopener noreferrer", text: "Map ↗", style: { marginLeft: "auto", flex: "none" },
        }),
      ),
    );
  }
  applyView();
  return shell(spec, h("div", {},
    svg,
    h("div", { class: "nxw-map-bar" }, zoomOut, zoomIn, zoomLabel, reset),
    h("p", { class: "nxw-sub", text: "Schematic ground — drag to pan, scroll or pinch to zoom. Open a point for the real map." }),
    list,
  ));
};

R.schedule = (spec) => {
  const days = [...new Set(spec.slots.map((slot) => slot.day))];
  const times = [...new Set(spec.slots.map((slot) => slot.time))];
  let picked = null;
  const grid = h("div", { style: { display: "grid", gap: "6px" } });
  grid.append(h("div", { style: { display: "grid", gridTemplateColumns: `64px repeat(${times.length}, minmax(0, 1fr))`, gap: "5px" } },
    h("span"),
    times.map((time) => h("span", { class: "nxw-sub", style: { textAlign: "center" }, text: time })),
  ));
  for (const day of days) {
    const row = h("div", { style: { display: "grid", gridTemplateColumns: `64px repeat(${times.length}, minmax(0, 1fr))`, gap: "5px", alignItems: "center" } },
      h("span", { class: "nxw-sub", text: day }),
    );
    for (const time of times) {
      const slot = spec.slots.find((item) => item.day === day && item.time === time);
      if (!slot) {
        row.append(h("span", { style: { height: "30px", borderRadius: "8px", border: "1px dashed var(--nxw-line)", opacity: ".4" } }));
        continue;
      }
      const button = h("button", { type: "button", class: "nxw-slot", style: { width: "100%" }, text: slot.label || "Free" });
      button.onclick = () => {
        picked = `${day} ${time}`;
        for (const other of grid.querySelectorAll(".nxw-slot")) other.classList.remove("is-picked");
        button.classList.add("is-picked");
        status.textContent = `Picked ${picked}`;
      };
      row.append(button);
    }
    grid.append(row);
  }
  const status = h("span", { class: "nxw-sub", text: spec.duration ? `Each slot is ${spec.duration}.` : "" });
  return shell(spec, h("div", {},
    h("div", { class: "nxw-scroll" }, grid),
    h("div", { class: "nxw-row", style: { marginTop: "10px" } }, status, h("span", { style: { flex: "1" } }),
      sendButton("Confirm slot", () => (picked ? `Booked ${picked}${spec.title ? ` for ${spec.title}` : ""}` : ""))),
  ));
};

function diffLines(before, after) {
  const a = String(before).split("\n");
  const b = String(after).split("\n");
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ kind: "ctx", text: a[i] }); i += 1; j += 1; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) { out.push({ kind: "del", text: a[i] }); i += 1; }
    else { out.push({ kind: "add", text: b[j] }); j += 1; }
  }
  while (i < n) { out.push({ kind: "del", text: a[i] }); i += 1; }
  while (j < m) { out.push({ kind: "add", text: b[j] }); j += 1; }
  return out.slice(0, 600);
}

R.diff = (spec) => {
  const lines = diffLines(spec.before, spec.after);
  const added = lines.filter((l) => l.kind === "add").length;
  const removed = lines.filter((l) => l.kind === "del").length;
  const view = h("div", { class: "nxw-diff" },
    lines.map((line) =>
      h("div", { class: line.kind === "add" ? "add" : line.kind === "del" ? "del" : "ctx", text: `${line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "} ${line.text}` }),
    ),
  );
  return shell(spec, h("div", {},
    h("div", { class: "nxw-meta" },
      spec.filename ? h("span", { text: spec.filename }) : null,
      h("span", { class: "nxw-ok", text: `+${added}` }),
      h("span", { class: "nxw-bad", text: `−${removed}` }),
    ),
    view,
  ));
};

R.imagevariants = (spec) => {
  const grid = h("div", { class: "nxw-grid" });
  spec.images.forEach((image) => {
    const node = h("button", { type: "button", class: "nxw-card" },
      h("div", { class: "nxw-thumb", style: { height: "104px" } }, h("img", { src: image.src, alt: image.label, loading: "lazy" })),
      h("b", { text: image.label }),
    );
    node.onclick = () => {
      for (const other of grid.children) other.classList.remove("is-picked");
      node.classList.add("is-picked");
      send(`Pick variant “${image.label}”${spec.title ? ` for ${spec.title}` : ""} — keep that direction.`);
    };
    grid.append(node);
  });
  return shell(spec, grid);
};

R.stylepicker = (spec) => {
  const grid = h("div", { class: "nxw-grid" });
  spec.styles.forEach((style) => {
    const node = h("button", { type: "button", class: "nxw-card" },
      h("div", { class: "nxw-thumb", style: { gap: "3px", padding: "8px" } },
        style.palette.length
          ? style.palette.map((colour) => h("i", { style: { flex: "1", height: "100%", borderRadius: "4px", background: colour, minWidth: "10px" } }))
          : h("span", { text: "Aa" }),
      ),
      h("b", { text: style.name }),
      style.description ? h("small", { text: style.description }) : null,
    );
    node.onclick = () => {
      for (const other of grid.children) other.classList.remove("is-picked");
      node.classList.add("is-picked");
      send(`Style: “${style.name}”${spec.title ? ` for ${spec.title}` : ""} — use it.`);
    };
    grid.append(node);
  });
  return shell(spec, grid);
};

R.slides = (spec) => {
  let index = 0;
  const stage = h("div", { style: { minHeight: "140px" } });
  const dots = h("div", { class: "nxw-dots" });
  const counter = h("span", { class: "nxw-sub" });
  const root = h("div", { tabindex: "0", style: { outline: "none" } });
  const paint = () => {
    const slide = spec.slides[index];
    stage.replaceChildren(...kids([
      slide.title ? h("p", { class: "nxw-q", text: slide.title }) : null,
      slide.body ? h("p", { text: slide.body }) : null,
      slide.bullets.length
        ? h("ul", { style: { margin: "0", paddingLeft: "18px", fontSize: "13px", lineHeight: "1.7" } },
            slide.bullets.map((bullet) => h("li", { text: bullet })))
        : null,
    ]));
    dots.replaceChildren(...spec.slides.map((_, i) => h("i", { class: i === index ? "on" : "" })));
    counter.textContent = `${index + 1} / ${spec.slides.length}`;
  };
  const move = (delta) => { index = Math.min(spec.slides.length - 1, Math.max(0, index + delta)); paint(); };
  root.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight") move(1);
    if (event.key === "ArrowLeft") move(-1);
  });
  paint();
  root.append(stage, h("div", { class: "nxw-steps" },
    h("button", { type: "button", class: "nxw-btn", text: "←", onclick: () => move(-1) }),
    h("button", { type: "button", class: "nxw-btn", text: "→", onclick: () => move(1) }),
    dots, h("span", { style: { flex: "1" } }), counter,
  ));
  return shell(spec, root);
};

R.storybook = (spec) => {
  let index = 0;
  const page = h("div");
  const counter = h("span", { class: "nxw-sub" });
  const paint = () => {
    const item = spec.pages[index];
    page.replaceChildren(
      h("p", { style: { fontSize: "14px", lineHeight: "1.7" }, text: item.text }),
      item.caption ? h("p", { class: "nxw-sub", text: item.caption }) : null,
    );
    counter.textContent = `${index + 1} / ${spec.pages.length}`;
  };
  const move = (delta) => { index = Math.min(spec.pages.length - 1, Math.max(0, index + delta)); paint(); };
  paint();
  return shell(spec, h("div", {}, page, h("div", { class: "nxw-row", style: { marginTop: "9px" } },
    h("button", { type: "button", class: "nxw-btn", text: "← Prev", onclick: () => move(-1) }),
    h("button", { type: "button", class: "nxw-btn", text: "Next →", onclick: () => move(1) }),
    h("span", { style: { flex: "1" } }), counter,
  )));
};

R.audio = (spec) => {
  const transcript = h("div", { class: "nxw-hidden", style: { marginTop: "9px", fontSize: "13px", lineHeight: "1.65", color: "var(--nxw-fg2)", whiteSpace: "pre-wrap" } , text: spec.transcript });
  const body = h("div");
  if (spec.src) {
    body.append(h("audio", { controls: true, src: spec.src, style: { width: "100%" } }));
  }
  if (spec.duration) body.append(h("div", { class: "nxw-meta", style: { marginTop: "8px" } }, h("span", { text: spec.duration })));
  if (spec.transcript) {
    const toggle = h("button", { type: "button", class: "nxw-btn", text: "Transcript", style: { marginTop: "9px" } });
    toggle.onclick = () => {
      const hidden = transcript.classList.toggle("nxw-hidden");
      toggle.textContent = hidden ? "Transcript" : "Hide transcript";
    };
    body.append(toggle, transcript);
  }
  return shell(spec, body);
};

const SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock";

R.miniapp = (spec, ctx) => {
  const frame = h("iframe", {
    class: "nxw-frame", sandbox: SANDBOX, referrerpolicy: "no-referrer", title: spec.title || "mini app",
    srcdoc: spec.html, style: { height: "320px" },
  });
  const row = h("div", { class: "nxw-row", style: { marginTop: "9px" } });
  const expand = h("button", { type: "button", class: "nxw-btn", text: "Expand" });
  expand.onclick = () => {
    const tall = frame.style.height === "520px";
    frame.style.height = tall ? "320px" : "520px";
    expand.textContent = tall ? "Expand" : "Collapse";
  };
  row.append(expand);
  if (typeof ctx?.openCanvas === "function") {
    const canvas = h("button", { type: "button", class: "nxw-btn", text: "Open in canvas" });
    canvas.onclick = () => ctx.openCanvas({ name: `${(spec.title || "app").replace(/[^\w.-]+/g, "-").toLowerCase()}.html`, source: spec.html, kind: "html" });
    row.append(canvas);
  }
  return shell(spec, h("div", {}, frame, row));
};

R.playground = (spec, ctx) => {
  const code = h("textarea", { class: "nxw-code", spellcheck: "false" });
  code.value = spec.code;
  code.style.height = Math.min(320, Math.max(120, spec.code.split("\n").length * 18 + 24)) + "px";
  const frame = h("iframe", { class: "nxw-frame nxw-hidden", sandbox: SANDBOX, referrerpolicy: "no-referrer", title: "output", style: { height: "200px" } });
  const build = () => {
    const source = code.value;
    if (spec.language === "html") return source;
    if (spec.language === "css") return `<!doctype html><meta charset="utf-8"><style>${source}</style><body style="font:15px system-ui;margin:20px">CSS applied to this page.</body>`;
    return `<!doctype html><meta charset="utf-8"><body style="font:15px system-ui;margin:0;padding:16px"><div id="out"></div><script>try{const out=document.getElementById('out');const log=(...a)=>{out.innerHTML+=a.map(x=>String(x)).join(' ')+'<br>';};const r=(function(){${source}\n})();if(r!==undefined)log('↳',r);}catch(e){document.body.insertAdjacentHTML('beforeend','<pre style="color:#b02a37">'+String(e)+'</pre>');}<\/script>`;
  };
  const run = h("button", { type: "button", class: "nxw-btn primary", text: "Run" });
  run.onclick = () => {
    frame.srcdoc = build();
    frame.classList.remove("nxw-hidden");
  };
  const reset = h("button", { type: "button", class: "nxw-btn", text: "Reset" });
  reset.onclick = () => { code.value = spec.code; frame.srcdoc = ""; frame.classList.add("nxw-hidden"); };
  const copy = h("button", { type: "button", class: "nxw-btn", text: "Copy" });
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(code.value); copy.textContent = "Copied"; }
    catch { copy.textContent = "Copy blocked"; }
    setTimeout(() => (copy.textContent = "Copy"), 1500);
  };
  const askSend = h("button", { type: "button", class: "nxw-btn", text: "Send edits" });
  askSend.onclick = () => send(`Here is my edited ${spec.language} for${spec.title ? ` ${spec.title}` : " the playground"}:\n${code.value}`);
  return shell(spec, h("div", {}, code, h("div", { class: "nxw-row", style: { marginTop: "8px" } }, run, reset, copy, askSend), frame));
};

R.booking = (spec) => {
  const list = h("div", { class: "nxw-opts" });
  spec.items.forEach((item) => {
    const button = h("button", { type: "button", class: "nxw-opt" },
      h("span", { class: "nxw-k", text: "✓" }),
      h("span", {}, h("b", { text: item.name }), item.detail ? h("small", { text: item.detail }) : null),
      h("span", { style: { marginLeft: "auto", textAlign: "right", flex: "none" } },
        item.time ? h("small", { text: item.time, style: { color: "inherit" } }) : null,
        item.price ? h("b", { text: item.price, style: { display: "block", fontSize: "12.5px" } }) : null),
    );
    button.onclick = () => {
      for (const other of list.children) other.classList.remove("is-picked");
      button.classList.add("is-picked");
      send(`Book: ${item.name}${item.time ? ` at ${item.time}` : ""}${item.price ? ` (${item.price})` : ""}`);
    };
    list.append(button);
  });
  return shell(spec, list);
};

R.products = (spec) => {
  const grid = h("div", { class: "nxw-grid" });
  spec.items.forEach((item) => {
    const card = h("div", { class: "nxw-card", style: { cursor: "default" } },
      item.image ? h("div", { class: "nxw-thumb", style: { height: "92px" } }, h("img", { src: item.image, alt: "", loading: "lazy" })) : null,
      h("b", { text: item.name }),
      item.detail ? h("small", { text: item.detail }) : null,
      h("div", { class: "nxw-row", style: { marginTop: "auto", paddingTop: "4px" } },
        item.price ? h("b", { text: item.price, style: { fontSize: "13px" } }) : null,
        h("span", { style: { flex: "1" } }),
        h("button", { type: "button", class: "nxw-btn", text: "Pick", onclick: () => send(`Pick: ${item.name}${item.price ? ` (${item.price})` : ""}`) }),
      ),
      item.url ? h("a", { class: "nxw-sub", href: item.url, target: "_blank", rel: "noopener noreferrer", text: "Open ↗" }) : null,
    );
    grid.append(card);
  });
  return shell(spec, grid);
};

R.recipe = (spec) => {
  const meta = h("div", { class: "nxw-meta" },
    [spec.meta.serves, spec.meta.time, spec.meta.level].filter(Boolean).map((value) => h("span", { text: value })),
  );
  const done = new Set();
  const progress = h("div", { class: "nxw-bar", style: { marginBottom: "9px" } }, h("i", { style: { width: "0%" } }));
  const list = h("div", { class: "nxw-opts" });
  spec.ingredients.forEach((ingredient) => {
    const button = h("button", { type: "button", class: "nxw-opt" }, h("span", { class: "nxw-k", text: "○" }), h("span", { text: ingredient }));
    button.onclick = () => {
      if (done.has(ingredient)) { done.delete(ingredient); button.classList.remove("is-picked"); button.querySelector(".nxw-k").textContent = "○"; }
      else { done.add(ingredient); button.classList.add("is-picked"); button.querySelector(".nxw-k").textContent = "✓"; }
      progress.firstChild.style.width = `${Math.round((done.size / spec.ingredients.length) * 100)}%`;
    };
    list.append(button);
  });
  return shell(spec, h("div", {},
    meta,
    spec.ingredients.length ? h("div", {}, progress, list) : null,
    spec.steps.length
      ? h("ol", { style: { margin: "14px 0 0", paddingLeft: "20px", fontSize: "13px", lineHeight: "1.65" } },
          spec.steps.map((step) => h("li", { text: step, style: { marginBottom: "7px" } })))
      : null,
  ));
};

R.itinerary = (spec) => {
  let index = 0;
  const tabs = h("div", { class: "nxw-strip" });
  const stage = h("div", { style: { marginTop: "10px" } });
  const paint = () => {
    tabs.replaceChildren(...spec.days.map((day, i) =>
      h("button", {
        type: "button", class: `nxw-slot${i === index ? " is-picked" : ""}`, text: day.title,
        onclick: () => { index = i; paint(); },
      })));
    const day = spec.days[index];
    stage.replaceChildren(
      day.items.length
        ? h("div", { class: "nxw-tl" }, day.items.map((item) =>
            h("div", { class: "nxw-tl-item" },
              item.time ? h("small", { text: item.time }) : null,
              h("b", { text: item.title }),
              item.detail ? h("p", { text: item.detail }) : null,
            )))
        : h("p", { class: "nxw-sub", text: "Nothing planned for this day." }),
    );
  };
  paint();
  return shell(spec, h("div", {}, tabs, stage));
};

R.board = (spec) => {
  const columns = spec.columns.map((column) => ({ ...column, cards: [...column.cards] }));
  const wrap = h("div", { style: { display: "grid", gap: "9px", gridTemplateColumns: `repeat(${Math.min(columns.length, 3)}, minmax(0, 1fr))` } });
  const paint = () => {
    wrap.replaceChildren();
    columns.forEach((column, columnIndex) => {
      const list = h("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
      column.cards.forEach((card, cardIndex) => {
        list.append(h("div", { style: { border: "1px solid var(--nxw-line)", borderRadius: "9px", padding: "7px 9px", fontSize: "12px", lineHeight: "1.45" } },
          h("div", { text: card }),
          h("div", { class: "nxw-row", style: { marginTop: "5px", gap: "4px" } },
            h("button", {
              type: "button", class: "nxw-btn", text: "←", style: { padding: "2px 7px", fontSize: "11px" },
              onclick: () => { if (columnIndex === 0) return; columns[columnIndex].cards.splice(cardIndex, 1); columns[columnIndex - 1].cards.push(card); paint(); },
            }),
            h("button", {
              type: "button", class: "nxw-btn", text: "→", style: { padding: "2px 7px", fontSize: "11px" },
              onclick: () => { if (columnIndex === columns.length - 1) return; columns[columnIndex].cards.splice(cardIndex, 1); columns[columnIndex + 1].cards.push(card); paint(); },
            }),
          ),
        ));
      });
      wrap.append(h("div", {},
        h("div", { class: "nxw-sub", style: { marginBottom: "6px", letterSpacing: ".06em", textTransform: "uppercase", fontSize: "10.5px" }, text: column.name }),
        list,
      ));
    });
  };
  paint();
  return shell(spec, h("div", {},
    wrap,
    h("div", { class: "nxw-row", style: { marginTop: "10px" } },
      sendButton("Send board", () => `Board${spec.title ? ` (${spec.title})` : ""}:\n${columns.map((column) => `${column.name}: ${column.cards.join(" | ")}`).join("\n")}`),
    ),
  ));
};

R.recap = (spec) => {
  const marks = { done: "✓", failed: "✕", running: "•", queued: "○" };
  return shell(spec, h("div", {},
    h("div", { class: "nxw-tl" }, spec.steps.map((step) =>
      h("div", { class: "nxw-tl-item" },
        h("small", { text: step.state }),
        h("b", { class: step.state === "failed" ? "nxw-bad" : "" , text: `${marks[step.state] || "•"} ${step.label}` }),
        step.detail ? h("p", { text: step.detail }) : null,
      ))),
    spec.artifacts?.length
      ? h("div", { class: "nxw-meta", style: { marginTop: "10px", marginBottom: "0" } }, spec.artifacts.map((name) => h("span", { text: name })))
      : null,
  ));
};

R.onboarding = (spec) => {
  let index = 0;
  const answers = [];
  const stage = h("div");
  const paint = () => {
    if (index >= spec.questions.length) {
      stage.replaceChildren(
        h("div", { class: "nxw-banner", text: "That is everything — Nexus can tailor the workspace now." }),
        h("div", { class: "nxw-opts" }, answers.map((a) => h("div", { class: "nxw-opt", style: { cursor: "default" } }, h("span", { class: "nxw-k", text: "✓" }), h("span", { text: `${a.q}: ${a.answer}` })))),
        h("div", { class: "nxw-row", style: { marginTop: "10px" } },
          sendButton("Apply these answers", () => `Setup answers:\n${answers.map((a) => `${a.q}: ${a.answer}`).join("\n")}`)),
      );
      return;
    }
    const question = spec.questions[index];
    stage.replaceChildren(
      h("p", { class: "nxw-sub", style: { marginBottom: "6px" }, text: `${index + 1} of ${spec.questions.length}` }),
      h("p", { class: "nxw-q", text: question.q }),
      h("div", { class: "nxw-chips" }, question.options.map((option) =>
        h("button", {
          type: "button", class: "nxw-chip", text: option.label,
          onclick: () => { answers.push({ q: question.q, answer: option.label }); index += 1; paint(); },
        }))),
    );
  };
  paint();
  return shell(spec, stage);
};

R.checkin = (spec) => {
  const answers = new Map();
  const rows = h("div");
  const paintRow = (question) => {
    const row = h("div", { style: { marginBottom: "12px" } },
      h("p", { style: { fontSize: "13px", marginBottom: "7px" }, text: question.q }),
      h("div", { class: "nxw-row" }, question.options.map((option) =>
        h("button", {
          type: "button", class: "nxw-chip", text: option.label,
          onclick: (event) => {
            answers.set(question.q, option.label);
            for (const other of event.currentTarget.parentElement.children) other.style.background = "";
            event.currentTarget.style.background = "var(--nxw-fg)";
            event.currentTarget.style.color = "#0b0c0f";
          },
        }))),
    );
    return row;
  };
  rows.append(...spec.questions.map(paintRow));
  return shell(spec, h("div", {}, rows, h("div", { class: "nxw-row" },
    sendButton("Send check-in", () => (answers.size ? `Check-in:\n${[...answers].map(([q, a]) => `${q} — ${a}`).join("\n")}` : "")),
  )));
};

R.goal = (spec) => {
  const progress = spec.goals.map((goal) => ({ ...goal }));
  const wrap = h("div");
  const paint = () => {
    wrap.replaceChildren(...progress.map((goal, index) => {
      const pct = Math.max(0, Math.min(100, Math.round((goal.current / goal.target) * 100)));
      return h("div", { class: "nxw-goal" },
        h("div", { class: "nxw-row" },
          h("b", { text: goal.name }),
          h("span", { text: `${goal.current}/${goal.target}${goal.unit ? ` ${goal.unit}` : ""} · ${pct}%` }),
        ),
        h("div", { class: "nxw-bar" }, h("i", { style: { width: `${pct}%` } })),
        h("div", { class: "nxw-row", style: { marginTop: "6px", gap: "5px" } },
          h("button", { type: "button", class: "nxw-btn", text: "−", style: { padding: "2px 9px" }, onclick: () => { progress[index].current = Math.max(0, progress[index].current - 1); paint(); } }),
          h("button", { type: "button", class: "nxw-btn", text: "+", style: { padding: "2px 9px" }, onclick: () => { progress[index].current = Math.min(progress[index].target * 2, progress[index].current + 1); paint(); } }),
          pct >= 100 ? h("span", { class: "nxw-sub nxw-ok", text: "done" }) : null,
        ),
      );
    }));
  };
  paint();
  return shell(spec, h("div", {}, wrap, h("div", { class: "nxw-row", style: { marginTop: "4px" } },
    sendButton("Send progress", () => `Progress${spec.title ? ` on ${spec.title}` : ""}:\n${progress.map((goal) => `${goal.name}: ${goal.current}/${goal.target}${goal.unit ? ` ${goal.unit}` : ""}`).join("\n")}`),
  )));
};

export const RENDERERS = R;

/* ───────────── mounting ───────────── */

export function renderWidget(spec, ctx = {}) {
  ensureWidgetStyles();
  const normal = normalizeWidget(spec);
  if (!normal) return null;
  const renderer = R[normal.type];
  if (typeof renderer !== "function") return null;
  const hostSend = typeof ctx.send === "function" ? ctx.send : CURRENT_SEND;
  const bound = (text) => {
    try {
      hostSend?.(String(text));
    } catch {}
  };
  const previousBind = RENDER_BIND;
  RENDER_BIND = bound;
  CURRENT_SEND = bound;
  let node = null;
  try {
    node = renderer(normal, ctx);
  } catch {
    node = null;
  } finally {
    RENDER_BIND = previousBind;
  }
  if (!node) return null;
  node.__nxwSend = bound;
  // the spec rides along in the markup, so a saved conversation can rebuild the
  // live widget on reload instead of restoring a picture with dead handlers
  try {
    const packed = JSON.stringify(spec);
    if (packed && packed.length <= 8000) node.setAttribute("data-nxw-spec", packed);
  } catch { /* a spec that cannot be packed still renders fine */ }
  bindTree(node);
  return node;
}

// Mount every widget found in a reply into `host`, in order, replacing the
// fences in `text` when a container is provided.
export function mountReply(host, text, ctx = {}) {
  if (!host) return 0;
  const widgets = [];
  const source = String(text || "");
  const fence = /```(?:nexus-widget|widget)[ \t]*\r?\n([\s\S]*?)```/g;
  for (const match of source.matchAll(fence)) {
    const parsed = (() => {
      try {
        return normalizeWidget(JSON.parse(match[1].replace(/,\s*([}\]])/g, "$1")));
      } catch {
        return null;
      }
    })();
    if (parsed) widgets.push(parsed);
  }
  if (!widgets.length) return 0;
  let mounted = 0;
  for (const spec of widgets.slice(0, 6)) {
    const node = renderWidget(spec, ctx);
    if (!node) continue;
    node.classList.add("nxw-rise");
    if (!prefersReduced()) {
      node.animate?.(
        [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
        { duration: 380, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" },
      );
    }
    host.append(node);
    mounted += 1;
  }
  return mounted;
}
