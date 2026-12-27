import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseHTML } from "linkedom";

// The doctrine is prompt text, so the risk is drift: it claims a format the
// client cannot render, or the client grows a format the doctrine never names.
// These tests keep the two in step.

const { document, window } = parseHTML("<!doctype html><html><head></head><body></body></html>");
globalThis.document = document;
globalThis.Node = window.Node;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Event = window.Event;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const { visualDoctrine } = await import("../src/lib/visual-doctrine.mjs");
const { prompt } = await import("../src/lib/prompt.mjs");
const { widgetPrompt } = await import("../src/lib/widget-prompt.mjs");
const { registry } = await import("../src/lib/tools.mjs");
const { PALETTES, SURFACES, normalizeSurface, chartFigure, CHART_KINDS } = await import("../public/charts.mjs");
const { normalizeWidget } = await import("../public/widgets-schema.mjs");

const doctrine = visualDoctrine();

test("the doctrine is installed in the system prompt", () => {
  const text = prompt(registry(""));
  assert.ok(text.includes("professional visual analyst"), "doctrine text is missing from prompt()");
  assert.ok(text.includes(doctrine.slice(0, 80)), "prompt() must carry the doctrine verbatim");
  // and it stays a doctrine, not a second essay
  assert.ok(doctrine.length > 1200 && doctrine.length < 3200, `doctrine is ${doctrine.length} chars`);
});

test("it names the formats that exist and refuses the ones that do not", () => {
  for (const kind of ["bar", "line", "waterfall", "candlestick"]) {
    assert.ok(CHART_KINDS.includes(kind));
  }
  assert.match(doctrine, /miniapp\/playground for arbitrary interactive HTML/);
  // what is still canvas work is named as such
  for (const missing of ["flowchart", "architecture", "simulation"]) {
    assert.ok(doctrine.includes(missing), `doctrine should admit there is no native ${missing}`);
  }
  // and what shipped as a native must not be denied
  assert.match(doctrine, /calculator \(inputs recompute outputs and bars in place\)/);
  assert.match(doctrine, /dashboard \(kpis, a trend, a table\)/);
  assert.ok(!doctrine.includes("no native dashboard"), "the dashboard is native now");
  assert.ok(!doctrine.includes("sortable-table"), "sheet and compare sort for real now");
  // no invented rendering syntax, and no invitation to fake a render
  assert.match(doctrine, /Do not offer Mermaid/);
  assert.match(doctrine, /never claim to have rendered something that is not in the reply/);
});

test("the doctrine carries the colour meaning and the integrity rules", () => {
  assert.match(doctrine, /Muted blue = primary/);
  assert.match(doctrine, /teal = positive or validated/);
  assert.match(doctrine, /amber = warning or pending/);
  assert.match(doctrine, /red = negative or critical/);
  assert.match(doctrine, /Never fabricate statistics, citations or coordinates/);
  assert.match(doctrine, /No emoji/);
  assert.match(doctrine, /palette "institutional" and surface "light"/);
});

test("both palettes and both surfaces are real, and the client honours them", () => {
  assert.ok(PALETTES.includes("institutional"));
  assert.ok(PALETTES.includes("premium"), "the brand palette stays the default");
  assert.deepEqual(SURFACES, ["dark", "light"]);
  assert.equal(normalizeSurface("light"), "light");
  assert.equal(normalizeSurface("LIGHT"), "light");
  assert.equal(normalizeSurface("paper"), "dark", "unknown surfaces fall back to the app glass");
  assert.equal(normalizeSurface(undefined), "dark");

  const spec = { type: "chart", kind: "bar", title: "Revenue", palette: "institutional", surface: "light",
    categories: ["Q1", "Q2"], series: [{ name: "R", values: [3, 5] }] };
  const normal = normalizeWidget(spec);
  assert.equal(normal.palette, "institutional");
  assert.equal(normal.surface, "light");
  assert.equal(normalizeWidget({ ...spec, surface: "neon" }).surface, undefined);

  const dark = chartFigure(normal, { doc: document });
  assert.equal(dark.dataset.palette, "institutional");
  assert.equal(dark.dataset.surface, "light");
  const plain = chartFigure({ ...spec, surface: "dark" }, { doc: document });
  assert.equal(plain.dataset.surface, undefined, "dark is the absence of the attribute");

  // the CSS really switches the ground, the ink and the legend
  const css = document.querySelector("#nxc-styles").textContent;
  assert.match(css, /\.nxc\[data-palette="institutional"\]/);
  assert.match(css, /--nxc-1:#4f8ad2/);
  assert.match(css, /\.nxc\[data-surface="light"\][^{]*\{[^}]*--nxc-ink:#1f2733/);
  assert.match(css, /\.nxc\[data-surface="light"\] \.nxc-plot[^{]*\{[^}]*#fcfdfe/);
  assert.match(css, /\.nxc\[data-surface="light"\] \.nxc-legend/);
  assert.match(css, /\.nxc-swatch\[data-palette="institutional"\]/);
});

test("the widget protocol offers the same two choices", () => {
  const text = widgetPrompt();
  assert.match(text, /institutional/);
  assert.match(text, /surface: dark \(default/);
  assert.match(text, /no architecture or simulation widget/);
  // these five are native now, so the protocol must offer them
  for (const native of ["calculator", "dashboard", "flowchart", "sheet", "compare"]) assert.ok(text.includes(native), `${native} missing from the widget protocol`);
  // the tables are sortable now, so the protocol must not deny it
  assert.ok(!/sortable-table/.test(text), "sheet and compare sort for real; do not call them static");
  assert.match(text, /kind "hbar"/, "the horizontal bar is offered to the model");
  // the cheat-sheet is generated from the catalogue, so it cannot go stale
  assert.match(text, /palette: premium \(default/);
});

test("nothing in the shipped prompts promises a renderer the client lacks", () => {
  const all = `${prompt(registry(""))}\n${widgetPrompt()}`;
  for (const forbidden of ["mermaid diagram syntax", "google maps embed", "recharts", "d3.js chart"]) {
    assert.ok(!all.toLowerCase().includes(forbidden), `prompt promises ${forbidden}`);
  }
  // every widget named in the doctrine is a real widget type
  const catalogue = fs.readFileSync("public/widgets-schema.mjs", "utf8");
  for (const name of ["compare", "sheet", "timeline", "conceptmap", "map", "schedule", "diff", "slides", "recap", "products", "board", "itinerary", "goal", "miniapp", "playground"]) {
    assert.ok(catalogue.includes(`${name}: {`), `${name} is not a widget type`);
  }
});
