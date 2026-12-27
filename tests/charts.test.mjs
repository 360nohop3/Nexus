import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseHTML } from "linkedom";

// Charts are DOM-heavy (SVG geometry, a full-screen panel, keyboard events),
// so these run against a real DOM rather than a mock.
const { document, window } = parseHTML("<!doctype html><html><head></head><body></body></html>");
globalThis.document = document;
globalThis.Node = window.Node;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Event = window.Event;

const {
  CHART_KINDS, KIND_LABEL, PALETTES,
  normalizeKind, kindLabel, normalizePalette,
  drawChart, chartFigure, chartLegend, chartTable, ensureChartStyles,
} = await import("../public/charts.mjs");
const { normalizeWidget } = await import("../public/widgets-schema.mjs");

const click = (node) => node.dispatchEvent(new window.Event("click", { bubbles: true }));
const escape = () => {
  const event = new window.Event("keydown", { bubbles: true });
  event.key = "Escape";
  document.dispatchEvent(event);
};

const DATA = {
  categories: ["Mon", "Tue", "Wed", "Thu", "Fri"],
  series: [
    { name: "This week", values: [12, 18, 9, 22, 17] },
    { name: "Last week", values: [8, 14, 11, 9, 20] },
  ],
};
const EXTRA = {
  scatter: { points: [[1, 5], [2, 8], [3, 3], [4, 9]] },
  bubble: { points: [[1, 5, 20], [2, 8, 60], [3, 3, 12], [4, 9, 90]] },
  candlestick: {
    candles: [
      { label: "d1", open: 10, high: 14, low: 8, close: 13 },
      { label: "d2", open: 13, high: 15, low: 9, close: 10 },
      { label: "d3", open: 10, high: 12, low: 7, close: 11 },
    ],
  },
  gantt: { tasks: [{ name: "Design", start: 0, end: 3 }, { name: "Build", start: 3, end: 8 }] },
  treemap: { tree: [{ name: "Web", value: 40 }, { name: "Docs", value: 25 }, { name: "Web/App", value: 15, parent: "Web" }] },
  sunburst: { tree: [{ name: "Web", value: 40 }, { name: "Docs", value: 25 }, { name: "Web/App", value: 15, parent: "Web" }] },
};

const specFor = (kind) => ({ type: "chart", kind, title: `${kind} check`, ...DATA, ...(EXTRA[kind] || {}) });

test("the catalogue is the twenty-one kinds that shipped", () => {
  assert.equal(CHART_KINDS.length, 21);
  const labels = CHART_KINDS.map((kind) => KIND_LABEL[kind]);
  for (const wanted of [
    "Line", "Bar", "Pie", "Histogram", "Scatter", "Box plot", "Area", "Donut",
    "Bubble", "Heatmap", "Radar", "Waterfall", "Funnel", "Gantt", "Treemap",
    "Sunburst", "Pareto", "Candlestick", "Stacked bar", "Violin", "Horizontal bar",
  ]) {
    assert.ok(labels.includes(wanted), `${wanted} missing from the catalogue`);
  }
});

test("kind names are forgiving, and never fall through to nothing", () => {
  const aliases = {
    "Line Graph": "line", "spline": "line", "Column chart": "bar", "stacked-columns": "stackedBar",
    "Doughnut": "donut", "hist": "histogram", "Dot plot": "scatter", "Box-and-whisker": "box",
    "spider": "radar", "Pyramid": "funnel", "OHLC": "candlestick", "tree-map": "treemap",
    "sun burst": "sunburst", "PARETO": "pareto", "violin plot": "violin", "heat-map": "heatmap",
    "horizontal bar": "hbar", "barh": "hbar", "leaderboard": "hbar", "Ranking": "hbar",
  };
  for (const [input, expected] of Object.entries(aliases)) {
    assert.equal(normalizeKind(input), expected, `${input} → ${normalizeKind(input)}`);
  }
  assert.equal(normalizeKind("banana"), "line");
  assert.equal(normalizeKind(undefined), "line");
  assert.equal(kindLabel("pie"), "Pie chart");
});

test("only curated palettes are accepted", () => {
  assert.deepEqual(PALETTES, ["premium", "aurora", "ember", "tide", "mono", "institutional"]);
  assert.equal(normalizePalette("AURORA"), "aurora");
  assert.equal(normalizePalette("#ff0000"), "premium");
  assert.equal(normalizePalette(undefined), "premium");
});

test("every kind draws a real SVG with marks, labels and no exceptions", () => {
  ensureChartStyles();
  for (const kind of CHART_KINDS) {
    const svg = drawChart(specFor(kind), { doc: document, width: 560, height: 300 });
    assert.ok(svg, `${kind} drew nothing`);
    assert.equal(svg.tagName.toLowerCase(), "svg");
    assert.match(svg.getAttribute("viewBox"), /^0 0 560 300$/);
    assert.ok(svg.querySelectorAll("rect,path,circle,line").length > 2, `${kind} has no marks`);
    assert.ok(svg.querySelector("title"), `${kind} has no hover values`);
  }
});

test("each kind draws the shape it is named after", () => {
  const shape = (kind) => {
    const svg = drawChart(specFor(kind), { doc: document, width: 560, height: 300 });
    return {
      rects: svg.querySelectorAll("rect").length,
      paths: svg.querySelectorAll("path").length,
      circles: svg.querySelectorAll("circle").length,
      lines: svg.querySelectorAll("line").length,
    };
  };
  assert.ok(shape("line").paths >= 2, "line needs a stroked path per series");
  assert.ok(shape("bar").rects >= 6, "bar needs one rect per value");
  assert.ok(shape("stackedBar").rects >= 6, "stacked bars need a rect per value");
  assert.equal(shape("pie").paths, 5, "pie has one slice per value");
  assert.equal(shape("donut").paths, 5, "donut slices are ring segments");
  assert.ok(shape("scatter").circles >= 4, "scatter needs a dot per point");
  assert.ok(shape("bubble").circles >= 4, "bubble needs a dot per point");
  assert.ok(shape("heatmap").rects >= 6, "heatmap needs a cell per category");
  assert.ok(shape("box").rects >= 1 && shape("box").lines >= 4, "box plot needs a box and whiskers");
  assert.ok(shape("violin").paths >= 2, "violin needs a density shape per series");
  assert.ok(shape("radar").paths >= 1, "radar needs a polygon per series");
  assert.ok(shape("waterfall").rects >= 5, "waterfall needs a bar per step plus a total");
  assert.ok(shape("funnel").paths >= 2, "funnel needs a stage per category");
  assert.ok(shape("gantt").rects >= 2, "gantt needs a bar per task");
  assert.ok(shape("treemap").rects >= 2, "treemap needs a cell per node");
  assert.ok(shape("sunburst").paths >= 2, "sunburst needs an arc per node");
  assert.ok(shape("pareto").rects >= 4, "pareto needs sorted bars");
  assert.ok(shape("candlestick").rects >= 2 && shape("candlestick").lines >= 2, "candles need bodies and wicks");
  assert.ok(shape("area").paths >= 2, "area needs a fill and a stroke");
});

test("colours are assigned per series, so two things can be compared", () => {
  const versus = chartFigure(specFor("bar"), { doc: document });
  assert.equal(versus.getAttribute("data-versus"), "true", "two series must read as a versus chart");
  const legend = chartLegend(specFor("bar"));
  assert.equal(legend.length, 2);
  assert.notEqual(legend[0].color, legend[1].color, "each side of a comparison gets its own colour");
  assert.match(versus.querySelector(".nxc-key i").getAttribute("style"), /--nxc-1/);

  const single = chartFigure({ ...specFor("line"), series: [DATA.series[0]] }, { doc: document });
  assert.equal(single.getAttribute("data-versus"), null);

  const pie = chartLegend(specFor("pie"));
  assert.ok(pie.length >= 4, "categorical charts colour every slice");
  assert.match(pie[0].color, /--nxc-1/);
  assert.match(pie[1].color, /--nxc-2/);
});

test("the palette rides on the figure, so the glow matches the chart", () => {
  const figure = chartFigure({ ...specFor("donut"), palette: "ember" }, { doc: document });
  assert.equal(figure.getAttribute("data-palette"), "ember");
  assert.match(figure.getAttribute("style"), /--nxc-accent/);
  const plot = figure.querySelector(".nxc-plot");
  assert.ok(plot, "the chart sits on a glass plot surface");
  assert.ok(figure.querySelector(".nxc-hint"), "the expand affordance is explained");
});

test("tapping the chart fills the screen, and every way out closes it", () => {
  const figure = chartFigure(specFor("line"), { doc: document });
  document.body.append(figure);
  const plot = figure.querySelector(".nxc-plot");

  click(plot);
  const overlay = document.querySelector(".nxc-full");
  assert.ok(overlay, "tap opens the full-screen panel");
  assert.equal(overlay.getAttribute("role"), "dialog");
  assert.equal(overlay.getAttribute("aria-modal"), "true");
  assert.ok(overlay.querySelector(".nxc-full-inner svg"), "the panel redraws the chart large");
  assert.ok(overlay.querySelector("button.nxc-close"));
  assert.equal(document.documentElement.style.overflow, "hidden", "the page behind is locked");

  escape();
  assert.equal(document.querySelector(".nxc-full"), null, "Escape closes the panel");
  assert.equal(document.documentElement.style.overflow, "", "scrolling is restored");

  click(plot);
  assert.ok(document.querySelector(".nxc-full"));
  click(document.querySelector(".nxc-close"));
  assert.equal(document.querySelector(".nxc-full"), null, "the close button works");

  click(plot);
  click(document.querySelector(".nxc-full"));
  assert.equal(document.querySelector(".nxc-full"), null, "a tap on the backdrop works");

  const expand = figure.querySelector(".nxc-expand");
  click(expand);
  assert.ok(document.querySelector(".nxc-full"), "the corner button opens it too");
  escape();
  figure.remove();
});

test("the colour rail offers premium sets only, and recolours in place", () => {
  const card = document.createElement("section");
  card.className = "nxw nxw-chart";
  const figure = chartFigure({ ...specFor("bar"), palette: "premium" }, { doc: document });
  card.append(figure);
  document.body.append(card);

  const swatches = [...figure.querySelectorAll(".nxc-swatch")];
  assert.deepEqual(swatches.map((s) => s.getAttribute("data-palette")), PALETTES);
  assert.equal(swatches[0].getAttribute("aria-pressed"), "true");

  click(swatches[1]);
  assert.equal(figure.getAttribute("data-palette"), "aurora", "the figure follows the choice");
  assert.equal(card.getAttribute("data-palette"), "aurora", "so does the card glow");
  assert.equal(swatches[1].getAttribute("aria-pressed"), "true");
  assert.equal(swatches[0].getAttribute("aria-pressed"), "false");
  assert.equal(document.querySelector(".nxc-full"), null, "picking a colour does not open the panel");

  click(figure.querySelector(".nxc-plot"));
  assert.equal(document.querySelector(".nxc-full").getAttribute("data-palette"), "aurora", "full screen keeps the palette");
  escape();
  card.remove();
});

test("labels are text, never markup", () => {
  const nasty = '<img src=x onerror="alert(1)">';
  const svg = drawChart({
    type: "chart", kind: "bar", title: nasty,
    categories: [nasty, "ok"], series: [{ name: nasty, values: [1, 2] }],
  }, { doc: document, width: 560, height: 300 });
  const figure = chartFigure({ type: "chart", kind: "pie", title: nasty, categories: [nasty, "ok"], series: [{ name: "n", values: [3, 4] }] }, { doc: document });
  assert.equal(svg.querySelectorAll("img").length, 0);
  assert.equal(figure.querySelectorAll("img").length, 0);
  assert.match(figure.textContent, /img src=x/);
});

test("nothing in the engine writes HTML strings", () => {
  const source = fs.readFileSync("public/charts.mjs", "utf8");
  assert.doesNotMatch(source, /\.innerHTML\s*=/, "no innerHTML anywhere");
  assert.doesNotMatch(source, /insertAdjacentHTML/, "no HTML injection");
  assert.match(source, /export const CHART_KINDS/);
  assert.match(source, /export function drawChart/);
  assert.match(source, /export function chartFigure/);
});

test("the styles are plain glass: palette, neutral outline, no neon bloom", () => {
  ensureChartStyles();
  const css = document.querySelector("#nxc-styles").textContent;
  for (let i = 1; i <= 8; i += 1) assert.match(css, new RegExp(`--nxc-${i}:#`), `palette hue ${i}`);
  assert.match(css, /--nxc-accent/);
  // plain marks: the surface is neutral glass, not a tinted halo
  assert.match(css, /\.nxc-plot\{[^}]*border:1px solid var\(--nxw-line/);
  assert.match(css, /\.nxc-plot\{[^}]*background:linear-gradient\(180deg,rgba\(255,255,255/);
  assert.ok(!css.includes("nxcSheen"), "no moving neon sheen");
  assert.ok(!/box-shadow:[^;]*(color-mix|var\(--nxc-accent\))/.test(css), "nothing glows");
  assert.match(css, /\.nxc-full\{position:fixed;inset:0/, "full screen panel");
  assert.match(css, /prefers-reduced-motion/, "motion is respected");
  assert.match(css, /data-palette="aurora"/);
  assert.match(css, /data-theme="day"/, "day theme has its own palette");
});

test("no mark carries a glow filter any more", () => {
  for (const kind of CHART_KINDS) {
    const svg = drawChart(specFor(kind), { doc: document, width: 420, height: 260, animate: false });
    assert.ok(svg, `${kind} drew nothing`);
    assert.equal(svg.querySelectorAll("filter").length, 0, `${kind} still emits a filter`);
    const markup = svg.outerHTML;
    assert.ok(!/filter:url\(#/.test(markup), `${kind} applies a filter`);
    assert.ok(!/url\(#[^)]*-f\d/.test(markup), `${kind} references a glow filter`);
  }
});

test("tables carry the exact numbers for every shape", () => {
  const bar = chartTable(specFor("bar"));
  assert.deepEqual(bar.head, ["Point", "This week", "Last week"]);
  assert.equal(bar.rows.length, 5);
  assert.equal(bar.rows[0][1], "12");

  const pie = chartTable(specFor("pie"));
  assert.equal(pie.head[1], "This week");
  assert.equal(pie.rows.length, 5);

  const candles = chartTable(specFor("candlestick"));
  assert.deepEqual(candles.head, ["Label", "Open", "High", "Low", "Close"]);
  assert.equal(candles.rows.length, 3);

  const gantt = chartTable(specFor("gantt"));
  assert.deepEqual(gantt.head, ["Task", "Start", "End"]);

  const tree = chartTable(specFor("treemap"));
  assert.deepEqual(tree.head, ["Item", "Value", "Parent"]);
  assert.equal(tree.rows.length, 3);
});

test("the schema accepts every kind and every new data shape", () => {
  for (const kind of CHART_KINDS) {
    const spec = normalizeWidget(specFor(kind));
    assert.ok(spec, `${kind} rejected by the schema`);
    assert.equal(spec.kind, kind);
  }
  const scatter = normalizeWidget({ type: "chart", kind: "scatter", points: [[1, 2], [3, 4, 9], { x: 5, y: 6 }] });
  assert.deepEqual(scatter.points, [[1, 2], [3, 4, 9], [5, 6]]);
  const candles = normalizeWidget({ type: "chart", kind: "candlestick", candles: [{ label: "d", open: 1, high: 3, low: 0.5, close: 2 }] });
  assert.equal(candles.candles.length, 1);
  const gantt = normalizeWidget({ type: "chart", kind: "gantt", tasks: [{ name: "a", start: 0, duration: 4 }] });
  assert.deepEqual(gantt.tasks, [{ name: "a", start: 0, end: 4 }]);
  const tree = normalizeWidget({ type: "chart", kind: "treemap", tree: [{ name: "a", value: 4 }, { name: "b", value: 2, parent: "a" }] });
  assert.equal(tree.tree.length, 2);
  const versus = normalizeWidget({ type: "chart", kind: "line", versus: true, series: [{ name: "a", values: [1, 2] }, { name: "b", values: [2, 1] }] });
  assert.equal(versus.versus, true);
  assert.equal(normalizeWidget({ type: "chart", kind: "nonsense", series: [{ name: "a", values: [1, 2] }] }).kind, "line");
  assert.equal(normalizeWidget({ type: "chart", kind: "bar" }), null, "a chart with no data is dropped");
});

test("bad data degrades instead of throwing", () => {
  const cases = [
    { type: "chart", kind: "box", series: [{ name: "one", values: [5, 5, 5, 5] }] },
    { type: "chart", kind: "violin", series: [{ name: "one", values: [1] }] },
    { type: "chart", kind: "gantt", tasks: [{ name: "x", start: 2, end: 2 }] },
    { type: "chart", kind: "heatmap", categories: ["a"], series: [{ name: "r", values: [0] }] },
    { type: "chart", kind: "candlestick", series: [{ name: "c", values: [5, 7, 6] }] },
    { type: "chart", kind: "pie", series: [{ name: "z", values: [0, 0] }] },
  ];
  for (const spec of cases) {
    const svg = drawChart(spec, { doc: document, width: 400, height: 220 });
    assert.ok(svg && svg.querySelectorAll("*").length > 2, `${spec.kind} collapsed`);
  }
});

const MONTHS = {
  kind: "bar",
  title: "Team Nova vs. Team Pulse",
  categories: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  series: [
    { name: "Team Nova", values: [64, 71, 60, 79, 53, 74, 80, 66, 77, 84, 62, 79] },
    { name: "Team Pulse", values: [58, 74, 66, 79, 62, 79, 71, 81, 70, 79, 66, 75] },
  ],
};

test("cyan leads and teal answers, on the card and inside the full-screen panel", () => {
  ensureChartStyles();
  const css = document.querySelector("#nxc-styles").textContent;
  // the two hues the product already uses, shipped as the default palette
  assert.match(css, /\.nxc,\.nxc-full\{--nxc-1:#4fe3ff;--nxc-2:#2bdfb4;/);
  // the panel is appended to <body>, outside .nxc — it needs its own tokens or
  // every mark in it renders black (which is exactly how it looked dim)
  assert.match(css, /\.nxc-full\[data-palette="aurora"\]/);
  assert.match(css, /body\[data-theme="day"\] \.nxc-full/);
  const legend = chartLegend(MONTHS);
  assert.equal(legend[0].color, "var(--nxc-1)");
  assert.equal(legend[1].color, "var(--nxc-2)");
});

test("labels are drawn at the size they are read at", () => {
  const sizes = (width) => {
    const svg = drawChart(MONTHS, { doc: document, width, height: Math.round(width * 0.58) });
    return [...svg.querySelectorAll("text")].map((node) => Number((node.getAttribute("style") || "").match(/font-size:([\d.]+)/)?.[1]));
  };
  const card = sizes(340);
  const full = sizes(1000);
  assert.ok(card.length && card.every((px) => px >= 9.5), `card ticks too small: ${card.join(",")}`);
  assert.ok(full.every((px) => px <= 16), `panel ticks too large: ${full.join(",")}`);
  // and a narrow card does not try to print twelve month names
  const svg = drawChart(MONTHS, { doc: document, width: 340, height: 197 });
  const months = [...svg.querySelectorAll("text")].filter((node) => /^[A-Z][a-z]{2}$/.test(node.textContent));
  assert.ok(months.length >= 4 && months.length <= 8, `card shows ${months.length} month labels`);
});

test("bars say their values when there is room for the number", () => {
  const values = (width, height) => [...drawChart(MONTHS, { doc: document, width, height }).querySelectorAll("text.nxc-val")];
  assert.equal(values(340, 197).length, 0, "a narrow card would only overlap itself");
  const big = values(1000, 460);
  assert.equal(big.length, 24, "the panel labels every one of the 24 bars");
  assert.deepEqual(big.slice(0, 2).map((node) => node.textContent), ["64", "58"]);
  const stacked = drawChart({ ...MONTHS, kind: "stackedBar" }, { doc: document, width: 1000, height: 460 });
  assert.ok([...stacked.querySelectorAll("text.nxc-val")].length >= 12, "stacked bars label their totals");
  const donut = drawChart({ kind: "donut", categories: ["a", "b", "c"], series: [{ name: "s", values: [50, 30, 20] }] }, { doc: document, width: 640, height: 380 });
  assert.ok([...donut.querySelectorAll("text.nxc-val")].length >= 3, "slices state their share");
});

test("bars sit on their band, and the grid is visible", () => {
  const svg = drawChart(MONTHS, { doc: document, width: 560, height: 320 });
  const grid = [...svg.querySelectorAll("line")];
  assert.ok(grid.length >= 4, "y grid lines are drawn");
  assert.match(grid[0].getAttribute("style"), /stroke-width:1/);
  // bars are centred in their band, so month labels must be centred too
  const months = [...svg.querySelectorAll("text")].filter((node) => node.textContent === "Jan");
  const bars = [...svg.querySelectorAll("rect")].slice(0, 2);
  const janLabel = Number(months[0].getAttribute("x"));
  const janBar = Number(bars[0].getAttribute("x"));
  assert.ok(Math.abs(janLabel - janBar) < 40, "the first month label lines up with its bars");
});

test("the panel is poured out of the card it was tapped from", () => {
  const source = fs.readFileSync("public/charts.mjs", "utf8");
  // FLIP: the panel starts on the card's rect and grows to full size
  assert.match(source, /function pourOpen\(overlay, inner, from, doc, accent\)/);
  assert.match(source, /easing: "cubic-bezier\(\.19,1,\.22,1\)"/);
  assert.match(source, /function pourClose\(overlay, inner, backTo, doc\)/);
  assert.match(source, /classList\.toggle\("nxc-flip"/);
  // light spreads from the tap, a sheen crosses the glass, the marks land after
  assert.match(source, /const ring = div\(doc, "nxc-ripple"\)/);
  assert.match(source, /const sweep = div\(doc, "nxc-sweep"\)/);
  assert.match(source, /setTimeout\(\(\) => \{ if \(!closed\) paintPanel\(true\); \}, 560\)/);
  // the overlay leaves the DOM at once, so a tap never lands on a dead layer
  assert.match(source, /overlay\.removeChild\(inner\)/);
  // and the panel is redrawn at its measured width, not a 720-unit guess
  assert.match(source, /function panelSize\(doc\)/);
  assert.match(source, /Math\.abs\(w - drawnAt\) > 12/);
});

test("horizontal bars rank long names and keep the whole name in the tooltip", () => {
  ensureChartStyles();
  const long = "Enterprise self-serve signups from organic search";
  const svg = drawChart(
    { kind: "hbar", categories: [long, "Mumbai pilot", "Partner referrals", "Docs"], series: [{ name: "Sessions", values: [40, 90, 12, 61] }] },
    { doc: document, width: 520, height: 280 },
  );
  const bars = [...svg.querySelectorAll("rect.nxc-bar")];
  assert.equal(bars.length, 4, "one bar per category");
  // longest first: the ranking is the picture
  const titles = [...svg.querySelectorAll("title")].map((node) => node.textContent);
  assert.match(titles[0], /Mumbai pilot/, "the largest value is drawn first");
  // the trimmed label is on the canvas, the full one is in the tooltip
  const labels = [...svg.querySelectorAll("text")].map((node) => node.textContent);
  assert.ok(labels.some((text) => text.includes("…")), "a long label is trimmed, not spilled");
  assert.ok(titles.some((text) => text.includes(long)), "the tooltip keeps the whole name");
  // every bar starts at the same zero line and stays inside the plot
  const lefts = bars.map((bar) => Number(bar.getAttribute("x")));
  assert.ok(Math.max(...lefts) - Math.min(...lefts) < 2, "bars share one baseline");
  for (const bar of bars) {
    const right = Number(bar.getAttribute("x")) + Number(bar.getAttribute("width"));
    assert.ok(right <= 520, "a bar cannot run past the canvas");
  }
});

test("horizontal bars stack several series in one row", () => {
  const svg = drawChart(
    { kind: "hbar", categories: ["a", "b"], series: [{ name: "x", values: [3, 5] }, { name: "y", values: [2, 1] }] },
    { doc: document, width: 420, height: 220 },
  );
  assert.equal(svg.querySelectorAll("rect.nxc-bar").length, 4, "two series on two rows");
});
