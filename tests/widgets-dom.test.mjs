import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { FIXTURES, FIXTURE_NAMES } from "./widget-fixtures.mjs";

// A real DOM (linkedom) so renderers, handlers and DOM writes are exercised
// for every widget type, not just imported.
const { document, window } = parseHTML("<!doctype html><html><head></head><body></body></html>");
globalThis.document = document;
globalThis.Node = window.Node;
globalThis.HTMLElement = window.HTMLElement;
globalThis.HTMLTextAreaElement = window.HTMLTextAreaElement;
globalThis.Event = window.Event;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const { renderWidget, mountReply, RENDERERS, ensureWidgetStyles } = await import("../public/widgets.mjs");
const { WIDGET_NAMES } = await import("../public/widgets-schema.mjs");

const click = (node) => node.dispatchEvent(new window.Event("click", { bubbles: true }));
const byText = (root, text, selector = "button") =>
  [...root.querySelectorAll(selector)].find((node) => node.textContent.includes(text));

test("every widget type renders a real node", () => {
  ensureWidgetStyles();
  assert.ok(document.querySelector("#nxw-styles"), "styles injected once");
  for (const type of WIDGET_NAMES) {
    const node = renderWidget(FIXTURES[type], { send() {} });
    assert.ok(node, `${type} failed to render`);
    assert.equal(node.getAttribute("data-nxw"), type);
    assert.ok(node.textContent.trim().length > 0, `${type} rendered empty`);
  }
  assert.equal(Object.keys(RENDERERS).length, WIDGET_NAMES.length);
});

test("invalid or unknown specs render nothing", () => {
  assert.equal(renderWidget({ type: "nope" }), null);
  assert.equal(renderWidget(null), null);
  assert.equal(renderWidget({ type: "poll", options: ["solo"] }), null);
});

test("poll counts votes and sends them", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.poll, { send: (text) => sent.push(text) });
  click(node.querySelectorAll(".nxw-opt")[1]);
  assert.match(node.textContent, /100%/, "vote shows a tally");
  click(byText(node, "Send vote"));
  assert.deepEqual(sent, ["Voted: No — poll: Ship on Friday?"]);
});

test("poll keeps one answer unless multi is set", () => {
  const node = renderWidget({ type: "poll", options: ["A", "B", "C"], multi: false }, { send() {} });
  const opts = node.querySelectorAll(".nxw-opt");
  click(opts[0]);
  click(opts[1]);
  const pressed = [...node.querySelectorAll(".nxw-opt")].filter((o) => o.getAttribute("aria-pressed") === "true");
  assert.equal(pressed.length, 1);
});

test("mcq marks right and wrong and explains", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.mcq, { send: (text) => sent.push(text) });
  click(node.querySelectorAll(".nxw-opt")[1]);
  assert.ok(node.querySelector(".nxw-bad"), "wrong choice flagged");
  assert.match(node.textContent, /It streams tokens/);
  click(byText(node, "Send answer"));
  assert.match(sent[0], /My answer to “Which is a stream\?”: Postgres/);
});

test("quiz runs to a score", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.quiz, { send: (text) => sent.push(text) });
  click(node.querySelectorAll(".nxw-opt")[1]);
  click(byText(node, "Finish quiz"));
  assert.match(node.textContent, /Score 1 \/ 1/);
  click(byText(node, "Send my score"));
  assert.match(sent[0], /1\/1/);
});

test("chips send their label", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.chips, { send: (text) => sent.push(text) });
  click(node.querySelectorAll(".nxw-chip")[0]);
  assert.deepEqual(sent, ["Go deeper"]);
});

test("form blocks on required fields then sends every value", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.form, { send: (text) => sent.push(text) });
  const submit = byText(node, "Build it");
  click(submit);
  assert.equal(sent.length, 0, "required field blocks submit");
  assert.match(node.textContent, /Audience is required/);
  const inputs = node.querySelectorAll("input, select");
  assert.equal(inputs.length, 2);
  assert.equal(inputs[1].tagName, "SELECT");
  assert.equal(inputs[1].querySelectorAll("option").length, 2, "select renders its options");
  inputs[0].value = "founders";
  click(submit);
  assert.match(sent[0], /Audience: founders/);
});

test("rating sends stars plus a note", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.rating, { send: (text) => sent.push(text) });
  click(node.querySelectorAll(".nxw-star")[3]);
  node.querySelector("input[type=text]").value = "quick";
  click(byText(node, "Send rating"));
  assert.equal(sent[0], "Rating 4/5 — quick (How was it?)");
});

test("flashcards flip and move", () => {
  const node = renderWidget({ type: "flashcards", cards: [{ front: "Q1", back: "A1" }, { front: "Q2", back: "A2" }] }, { send() {} });
  const flip = node.querySelector(".nxw-flip");
  assert.match(flip.textContent, /Q1/);
  click(flip);
  assert.match(node.querySelector(".nxw-flip").textContent, /A1/);
  click(byText(node, "Next"));
  assert.match(node.querySelector(".nxw-flip").textContent, /Q2/);
  assert.match(node.textContent, /2 \/ 2/);
});

test("tutor reveals one hint at a time and keeps the answer last", () => {
  const node = renderWidget(FIXTURES.tutor, { send() {} });
  assert.doesNotMatch(node.textContent, /Retry on 503/);
  click(byText(node, "Reveal hint"));
  assert.match(node.textContent, /Hint 1/);
  assert.doesNotMatch(node.textContent, /Hint 2/);
  click(byText(node, "Reveal hint"));
  assert.match(node.textContent, /Hint 2/);
  assert.match(node.textContent, /Retry on 503/, "answer appears once hints are done");
});

test("chart draws series and toggles a table", () => {
  const node = renderWidget(FIXTURES.chart, { send() {} });
  assert.ok(node.querySelector("svg"));
  assert.equal(node.querySelectorAll("svg rect").length, 2, "one bar per value");
  const tableWrap = node.querySelectorAll(".nxw-scroll")[0];
  assert.ok(tableWrap.classList.contains("nxw-hidden"));
  click(byText(node, "Table"));
  assert.ok(!node.querySelectorAll(".nxw-scroll")[0].classList.contains("nxw-hidden"));
  assert.equal(node.querySelectorAll(".nxw-scroll")[0].querySelectorAll("tr").length, 3, "header + 2 rows");
  assert.match(node.textContent, /Signups/);
});

test("diff counts additions and removals", () => {
  const node = renderWidget(FIXTURES.diff, { send() {} });
  assert.match(node.textContent, /\+2/);
  assert.match(node.textContent, /−2/);
  const lines = node.querySelectorAll(".nxw-diff div");
  assert.equal([...lines].filter((l) => l.className === "add").length, 2);
  assert.equal([...lines].filter((l) => l.className === "del").length, 2);
});

test("schedule picks a slot and confirms it", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.schedule, { send: (text) => sent.push(text) });
  const slots = node.querySelectorAll(".nxw-slot");
  assert.equal(slots.length, 2);
  click(slots[1]);
  assert.match(node.textContent, /Picked Tue 10:00/);
  click(byText(node, "Confirm slot"));
  assert.equal(sent[0], "Booked Tue 10:00 for Kickoff");
});

test("sheet recalculates and sends CSV", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.sheet, { send: (text) => sent.push(text) });
  const inputs = node.querySelectorAll("tbody input"); // the filter box is not a cell
  assert.equal(inputs.length, 4);
  inputs[3].value = "30";
  inputs[3].dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.match(node.textContent, /Cost: 42/);
  click(byText(node, "Send sheet"));
  assert.match(sent[0], /Item,Cost/);
  assert.match(sent[0], /Domain,12/);
  assert.match(sent[0], /Hosting,30/);
});

test("sheet sorts by column, restores the entered order, and filters rows", () => {
  const sent = [];
  const spec = {
    type: "sheet",
    title: "Costs",
    columns: ["Item", "Cost"],
    rows: [["Domain", "12"], ["Hosting", "20"], ["Design", "7"]],
  };
  const node = renderWidget(spec, { send: (text) => sent.push(text) });
  const visible = () =>
    [...node.querySelectorAll("tbody tr")]
      .filter((tr) => !tr.classList.contains("nxw-hidden"))
      .map((tr) => tr.querySelector("input").value);
  const costHeader = [...node.querySelectorAll(".nxw-th-btn")][1];

  click(costHeader);
  assert.deepEqual(visible(), ["Design", "Domain", "Hosting"], "ascending by cost");
  click(costHeader);
  assert.deepEqual(visible(), ["Hosting", "Domain", "Design"], "descending by cost");
  click(costHeader);
  assert.deepEqual(visible(), ["Domain", "Hosting", "Design"], "third tap restores the entered order");
  assert.equal(node.querySelector("th[data-dir]"), null, "no header claims a sort it is not doing");

  const filter = node.querySelector(".nxw-filter");
  filter.value = "host";
  filter.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.deepEqual(visible(), ["Hosting"]);
  assert.match(node.textContent, /1 of 3 rows/);
  // totals follow the filter: 20, not 39
  assert.match(node.querySelector(".nxw-sub").textContent, /Cost: 20/);
  click(byText(node, "Send sheet"));
  assert.match(sent[0], /Hosting,20/);
  assert.ok(!sent[0].includes("Domain"), "a filtered row does not ride along in the CSV");

  filter.value = "zzz";
  filter.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(visible().length, 0);
  assert.match(node.textContent, /No rows match/);
});

test("a typed cell survives a sort", () => {
  const node = renderWidget(
    { type: "sheet", columns: ["Item", "Cost"], rows: [["A", "1"], ["B", "2"]] },
    { send() {} },
  );
  const first = node.querySelectorAll("tbody tr")[0].querySelectorAll("input")[1];
  first.value = "99";
  first.dispatchEvent(new window.Event("input", { bubbles: true }));
  click([...node.querySelectorAll(".nxw-th-btn")][1]);
  const costs = [...node.querySelectorAll("tbody tr")].map((tr) => tr.querySelectorAll("input")[1].value);
  assert.deepEqual(costs, ["2", "99"], "the edit is still there after the reorder");
  assert.match(node.querySelector(".nxw-sub").textContent, /Cost: 101/);
});

test("compare sorts by column and marks the cells that differ", () => {
  const node = renderWidget(
    {
      type: "compare",
      title: "Hosts",
      columns: [{ name: "Vercel" }, { name: "Netlify" }],
      rows: [
        { label: "Edge", values: ["yes", "yes"] },
        { label: "Price", values: ["$20", "$19"] },
        { label: "Region", values: ["6", "1"] },
      ],
    },
    { send() {} },
  );
  const labels = () => [...node.querySelectorAll("tbody tr td:first-child")].map((td) => td.textContent);
  assert.deepEqual(labels(), ["Edge", "Price", "Region"]);
  // cells that differ from the first column are underlined, identical ones are not
  assert.deepEqual([...node.querySelectorAll(".nxw-changed")].map((td) => td.textContent).sort(), ["$19", "1"]);
  click([...node.querySelectorAll(".nxw-th-btn")][0]);
  assert.deepEqual(labels(), ["Region", "Price", "Edge"], "numeric-aware ascending");
  click([...node.querySelectorAll(".nxw-th-btn")][0]);
  assert.deepEqual(labels(), ["Edge", "Price", "Region"], "descending");
});

test("goal tracker adjusts progress and reports", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.goal, { send: (text) => sent.push(text) });
  click(byText(node, "+"));
  assert.match(node.textContent, /3\/5/);
  click(byText(node, "Send progress"));
  assert.match(sent[0], /Ship v1: 3\/5 steps/);
});

test("board moves cards between columns and sends the plan", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.board, { send: (text) => sent.push(text) });
  const cardRow = node.querySelectorAll(".nxw-row")[0];
  const arrows = cardRow.querySelectorAll("button");
  assert.equal(arrows.length, 2);
  click(arrows[1]);
  click(byText(node, "Send board"));
  assert.match(sent[0], /Todo: B/);
  assert.match(sent[0], /Doing: A/);
});

test("onboarding collects answers then sends them", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.onboarding, { send: (text) => sent.push(text) });
  click(node.querySelector(".nxw-chip"));
  click(byText(node, "Apply these answers"));
  assert.match(sent[0], /What do you build\?: Sites/);
});

test("checkin requires a choice before sending", () => {
  const sent = [];
  const node = renderWidget(FIXTURES.checkin, { send: (text) => sent.push(text) });
  click(byText(node, "Send check-in"));
  assert.equal(sent.length, 0);
  click(byText(node, "4"));
  click(byText(node, "Send check-in"));
  assert.match(sent[0], /Energy today\? — 4/);
});

test("slides and storybook navigate", () => {
  const slides = renderWidget(FIXTURES.slides, { send() {} });
  assert.match(slides.textContent, /Intro/);
  click(byText(slides, "→"));
  assert.match(slides.textContent, /2 \/ 2/);
  assert.match(slides.textContent, /Next/);
  assert.doesNotMatch(slides.textContent, /null/);
  const story = renderWidget(FIXTURES.storybook, { send() {} });
  assert.match(story.textContent, /Once upon a time/);
});

test("miniapp and playground frames stay sandboxed", () => {
  const app = renderWidget(FIXTURES.miniapp, { send() {} });
  const frame = app.querySelector("iframe");
  assert.match(frame.getAttribute("sandbox"), /allow-scripts/);
  assert.doesNotMatch(frame.getAttribute("sandbox"), /allow-same-origin/);
  assert.match(frame.getAttribute("srcdoc"), /onclick/);

  const play = renderWidget(FIXTURES.playground, { send() {} });
  const textarea = play.querySelector("textarea");
  textarea.value = "return 2 + 2;";
  click(byText(play, "Run"));
  const out = play.querySelector("iframe");
  assert.ok(!out.classList.contains("nxw-hidden"));
  assert.match(out.getAttribute("srcdoc"), /2 \+ 2/);
});

test("miniapp offers the canvas when the host supports it", () => {
  const opened = [];
  const app = renderWidget(FIXTURES.miniapp, { send() {}, openCanvas: (payload) => opened.push(payload) });
  click(byText(app, "Open in canvas"));
  assert.equal(opened.length, 1);
  assert.match(opened[0].source, /onclick/);
  assert.match(opened[0].name, /\.html$/);
});

test("labels are escaped, never injected as markup", () => {
  const evil = '<img src=x onerror="alert(1)">';
  const poll = renderWidget({ type: "poll", options: [evil, "safe"] }, { send() {} });
  assert.equal(poll.querySelectorAll("img").length, 0, "no markup from option labels");
  assert.match(poll.textContent, /onerror/);
  const slides = renderWidget({ type: "slides", slides: [{ title: evil, bullets: [evil] }] }, { send() {} });
  assert.equal(slides.querySelectorAll("img").length, 0);
});

test("concept map nodes are clickable and report connections", () => {
  const node = renderWidget(FIXTURES.conceptmap, { send() {} });
  const groups = node.querySelectorAll(".nxw-node");
  assert.equal(groups.length, 2);
  click(groups[0]);
  assert.match(node.textContent, /1 connection/);
});

test("mountReply mounts widgets in order and skips broken blocks", () => {
  const host = document.createElement("div");
  const text = [
    "Some prose.",
    "```nexus-widget",
    '{"type":"chips","options":["a"]}',
    "```",
    "```nexus-widget",
    "{broken json}",
    "```",
    "```nexus-widget",
    '{"type":"rating","scale":5}',
    "```",
  ].join("\n");
  const count = mountReply(host, text, { send() {} });
  assert.equal(count, 2);
  assert.equal(host.querySelectorAll("[data-nxw]").length, 2);
  assert.equal(host.querySelectorAll("[data-nxw]")[0].getAttribute("data-nxw"), "chips");
});

test("two widgets on one page keep their own send context", () => {
  const a = [];
  const b = [];
  const first = renderWidget({ type: "chips", options: ["one"] }, { send: (text) => a.push(text) });
  const second = renderWidget({ type: "chips", options: ["two"] }, { send: (text) => b.push(text) });
  click(second.querySelector(".nxw-chip"));
  click(first.querySelector(".nxw-chip"));
  assert.deepEqual(a, ["one"]);
  assert.deepEqual(b, ["two"]);
});

/* ── calculator: it has to compute, safely ─────────────────────────────── */

const { evaluateExpression } = await import("../public/widgets.mjs");

test("the calculator evaluator does arithmetic, functions and input names", () => {
  assert.equal(evaluateExpression("cash/burn", { cash: 40000, burn: 5000 }), 8);
  assert.equal(evaluateExpression("(a+b)*2", { a: 3, b: 7 }), 20);
  assert.equal(evaluateExpression("-a + b^2", { a: 4, b: 3 }), 5);
  assert.equal(evaluateExpression("max(a, b)*2", { a: 3, b: 7 }), 14);
  assert.equal(evaluateExpression("round(10/3, 2)", {}), 3.33);
  assert.equal(evaluateExpression("sqrt(81) % 5", {}), 4);
});

test("the calculator evaluator refuses anything that is not a formula", () => {
  // no statements, no calls outside the list, no unknown names, no divide by zero
  for (const bad of ["alert(1)", "a; b", "a()", "(1+2", "1/0", "eval('1')", "window.location", ""]) {
    assert.throws(() => evaluateExpression(bad, { a: 1, b: 2 }), /invalid formula/, `${bad} should be refused`);
  }
});

test("a calculator recomputes outputs and bars as the inputs move", () => {
  const node = renderWidget(FIXTURES.calculator, { send() {} });
  const values = () => [...node.querySelectorAll(".nxw-calc-line b")].map((b) => b.textContent);
  assert.deepEqual(values(), ["8 months", "60,000"]);
  assert.equal(node.querySelectorAll(".nxw-calc-bar").length, 2);

  const slider = node.querySelector("input[type=range]");
  slider.value = "10000";
  slider.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.deepEqual(values(), ["4 months", "120,000"], "doubling the burn halves the runway");

  const cash = node.querySelector("input[type=number]");
  cash.value = "20000";
  cash.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.deepEqual(values(), ["2 months", "120,000"]);

  const readouts = [...node.querySelectorAll(".nxw-calc-read")].map((n) => n.textContent);
  assert.ok(readouts.includes("10,000"), `the slider mirrors its own value (saw ${readouts.join(" / ")})`);
});

test("a broken formula shows a dash instead of a wrong number", () => {
  const node = renderWidget(
    { type: "calculator", inputs: [{ key: "a", label: "A", value: 1 }], outputs: [{ label: "Boom", formula: "a/0" }] },
    { send() {} },
  );
  assert.equal(node.querySelector(".nxw-calc-line b").textContent, "—");
  assert.match(node.querySelector(".nxw-calc-line").className, /is-error/);
});

/* ── dashboard: honest by construction ────────────────────────────────── */

test("a dashboard never implies a baseline it was not given", () => {
  const node = renderWidget(FIXTURES.dashboard, { send() {} });
  const deltas = [...node.querySelectorAll(".nxw-kpi-delta")].map((d) => d.textContent);
  assert.deepEqual(deltas, ["+12 vs last month", "+4 — no baseline given"]);
  assert.match(node.querySelectorAll(".nxw-kpi-delta")[1].className, /muted/);
  assert.equal(node.querySelectorAll(".nxw-kpi").length, 2);
  assert.equal(node.querySelectorAll(".nxw-spark-dot").length, 5, "one dot per point");
  assert.equal(node.querySelectorAll(".nxw-dash-table tbody tr").length, 2);
});

test("a dashboard survives having only one of its three parts", () => {
  const kpiOnly = renderWidget({ type: "dashboard", kpis: [{ label: "A", value: 1 }] }, { send() {} });
  assert.equal(kpiOnly.querySelectorAll(".nxw-kpi").length, 1);
  assert.equal(kpiOnly.querySelector(".nxw-spark"), null);
  const trendOnly = renderWidget({ type: "dashboard", trend: { values: [1, 2, 3] } }, { send() {} });
  assert.ok(trendOnly.querySelector(".nxw-spark"));
  assert.equal(trendOnly.querySelectorAll(".nxw-kpi").length, 0);
});

test("both new widgets are in the catalogue the prompt is generated from", async () => {
  const { WIDGET_NAMES } = await import("../public/widgets-schema.mjs");
  assert.equal(WIDGET_NAMES.length, 37);
  for (const name of ["calculator", "dashboard", "flowchart"]) assert.ok(WIDGET_NAMES.includes(name), `${name} missing`);
});

/* ── flowchart: real geometry, not a claim ────────────────────────────── */

const boxesOf = (node) =>
  [...node.querySelectorAll(".nxw-fc-node")].map((el) => ({
    id: el.getAttribute("data-id"),
    x: Number(el.getAttribute("data-x")),
    y: Number(el.getAttribute("data-y")),
    w: Number(el.getAttribute("data-w")),
    h: Number(el.getAttribute("data-h")),
  }));

const segmentsOf = (node) =>
  [...node.querySelectorAll(".nxw-fc-edge")].map((path) => {
    const nums = path.getAttribute("d").match(/-?\d+(\.\d+)?/g).map(Number);
    const points = [];
    for (let i = 0; i < nums.length; i += 2) points.push({ x: nums[i], y: nums[i + 1] });
    return { from: path.getAttribute("data-from"), to: path.getAttribute("data-to"), points };
  });

test("a flowchart draws every node and every edge, inside its own frame", () => {
  const node = renderWidget(FIXTURES.flowchart, { send() {} });
  assert.equal(boxesOf(node).length, 6);
  assert.equal(segmentsOf(node).length, 7);
  const [, , w, h] = node.querySelector("svg").getAttribute("viewBox").split(" ").map(Number);
  for (const box of boxesOf(node)) {
    assert.ok(box.w > 60 && box.h >= 40, "boxes have real size");
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= w + 0.5 && box.y + box.h <= h + 0.5, `${box.id} sits inside the frame`);
  }
  for (const seg of segmentsOf(node)) {
    for (const point of seg.points) {
      assert.ok(point.x >= 0 && point.y >= 0 && point.x <= w + 0.5 && point.y <= h + 0.5, `${seg.from}->${seg.to} leaves the frame`);
    }
  }
});

test("flowchart edges never cross a node box they do not belong to", () => {
  const node = renderWidget(FIXTURES.flowchart, { send() {} });
  const boxes = boxesOf(node);
  for (const seg of segmentsOf(node)) {
    for (let i = 1; i < seg.points.length; i += 1) {
      const a = seg.points[i - 1];
      const b = seg.points[i];
      for (const box of boxes) {
        if (box.id === seg.from || box.id === seg.to) continue;
        const overlap = Math.min(a.x, b.x) < box.x + box.w && Math.max(a.x, b.x) > box.x
          && Math.min(a.y, b.y) < box.y + box.h && Math.max(a.y, b.y) > box.y;
        assert.ok(!overlap, `${seg.from}->${seg.to} runs through ${box.id}`);
      }
    }
  }
});

test("a cycle is drawn back along a channel instead of breaking the layout", () => {
  const node = renderWidget(
    {
      type: "flowchart",
      nodes: [{ id: "a", label: "Ask" }, { id: "b", label: "Answer" }, { id: "c", label: "Revise" }],
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a", label: "again" }],
    },
    { send() {} },
  );
  const [cycle] = segmentsOf(node).filter((seg) => seg.from === "c" && seg.to === "a");
  assert.ok(cycle, "the back edge exists");
  const boxes = boxesOf(node);
  const maxBottom = Math.max(...boxes.map((box) => box.y + box.h));
  assert.ok(Math.max(...cycle.points.map((p) => p.y)) > maxBottom, "the back edge routes below the boxes");
  assert.equal(node.querySelectorAll(".nxw-fc-edge-label").length, 1);
});

test("a forty-node graph still lays out without stacking boxes on each other", () => {
  const nodes = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, label: `Step ${i}`, shape: ["rect", "rounded", "decision", "cylinder"][i % 4] }));
  const edges = Array.from({ length: 80 }, (_, i) => ({ from: `n${i % 40}`, to: `n${(i * 7 + 3) % 40}` }));
  const node = renderWidget({ type: "flowchart", title: "Big", nodes, edges }, { send() {} });
  const boxes = boxesOf(node).slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
  assert.equal(boxes.length, 40);
  for (let i = 1; i < boxes.length; i += 1) {
    const a = boxes[i - 1];
    const b = boxes[i];
    const sameColumn = Math.abs(a.x - b.x) < 1;
    if (!sameColumn) continue;
    assert.ok(b.y >= a.y + a.h - 0.5, `${a.id} and ${b.id} overlap in one column`);
  }
});

/* ── map: pan, zoom, thin labels, come back ───────────────────────────── */

const pointerEvent = (type, props) => {
  const event = new window.Event(type, { bubbles: true });
  for (const [key, value] of Object.entries(props)) Object.defineProperty(event, key, { value });
  return event;
};

const mapFixture = {
  type: "map",
  title: "Tight cluster",
  points: [
    { name: "Andheri", lat: 19.12, lng: 72.85 }, { name: "Bandra", lat: 19.06, lng: 72.83 },
    { name: "Colaba", lat: 18.96, lng: 72.81 }, { name: "Dadar", lat: 19.02, lng: 72.85 },
    { name: "Powai", lat: 19.12, lng: 72.91 }, { name: "Thane", lat: 19.22, lng: 72.98 },
    { name: "Pune", lat: 18.52, lng: 73.86 }, { name: "Nashik", lat: 19.99, lng: 73.79 },
  ],
};

test("dragging the map moves the viewBox and nothing else", () => {
  const node = renderWidget(mapFixture, { send() {} });
  const svg = node.querySelector("svg");
  assert.equal(svg.getAttribute("viewBox"), "0.0 0.0 420.0 210.0");
  const marks = svg.querySelectorAll(".nxw-map-dot").length;
  svg.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 100, pointerId: 1, button: 0 }));
  svg.dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 90, pointerId: 1 }));
  svg.dispatchEvent(pointerEvent("pointerup", { clientX: 60, clientY: 90, pointerId: 1 }));
  const [x, y, w, h] = svg.getAttribute("viewBox").split(" ").map(Number);
  assert.equal(w, 420, "a drag does not zoom");
  assert.equal(h, 210);
  assert.ok(Math.abs(x - 40) < 0.2, `dragging left 40px moved the view right (x=${x})`);
  assert.ok(Math.abs(y - 10) < 0.2, `dragging up 10px moved the view down (y=${y})`);
  assert.equal(svg.querySelectorAll(".nxw-map-dot").length, marks, "no dot is lost to a pan");
});

test("zooming clamps, thins the labels and reset restores the frame exactly", () => {
  const node = renderWidget(mapFixture, { send() {} });
  const svg = node.querySelector("svg");
  const full = svg.dataset.labels;
  assert.ok(Number(full) < mapFixture.points.length, "some labels are withheld at full view");
  for (let i = 0; i < 40; i += 1) svg.dispatchEvent(pointerEvent("wheel", { deltaY: -900, clientX: 210, clientY: 105 }));
  const [, , w] = svg.getAttribute("viewBox").split(" ").map(Number);
  assert.ok(Math.abs(w - 60) < 0.2, `zoom stops at seven times (w=${w})`);
  assert.equal(svg.dataset.labels, String(mapFixture.points.length), "every label fits once zoomed in");
  for (let i = 0; i < 60; i += 1) svg.dispatchEvent(pointerEvent("wheel", { deltaY: 900, clientX: 210, clientY: 105 }));
  assert.equal(svg.getAttribute("viewBox"), "0.0 0.0 420.0 210.0", "zooming out stops at the full frame");
  assert.equal(svg.dataset.labels, full, "thinning is a function of the view, not of history");
  [...node.querySelectorAll("button")].find((b) => b.textContent === "Reset view")
    .dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(svg.getAttribute("viewBox"), "0.0 0.0 420.0 210.0");
  assert.equal(svg.dataset.zoom, "1.00");
});

test("a pinch zooms and pointer capture is released on the way out", () => {
  const node = renderWidget(mapFixture, { send() {} });
  const svg = node.querySelector("svg");
  svg.dispatchEvent(pointerEvent("pointerdown", { clientX: 180, clientY: 100, pointerId: 1, button: 0 }));
  svg.dispatchEvent(pointerEvent("pointerdown", { clientX: 240, clientY: 100, pointerId: 2, button: 0 }));
  assert.match(svg.getAttribute("class"), /is-dragging/);
  svg.dispatchEvent(pointerEvent("pointermove", { clientX: 300, clientY: 100, pointerId: 2 }));
  const [, , w] = svg.getAttribute("viewBox").split(" ").map(Number);
  assert.ok(w < 420, `fingers apart zoomed in (w=${w})`);
  svg.dispatchEvent(pointerEvent("pointerup", { clientX: 300, clientY: 100, pointerId: 2 }));
  svg.dispatchEvent(pointerEvent("pointerup", { clientX: 180, clientY: 100, pointerId: 1 }));
  assert.ok(!/is-dragging/.test(svg.getAttribute("class")), "the grabbing state ends");
});

test("svg attributes keep their real names", () => {
  // `view-box` is not `viewBox`: a generic camelCase pass once broke every svg
  const node = renderWidget(FIXTURES.dashboard, { send() {} });
  const svg = node.querySelector(".nxw-spark-svg");
  assert.ok(svg.getAttribute("viewBox"), "the sparkline has a viewBox");
  assert.equal(svg.getAttribute("view-box"), null);
  const map = renderWidget(mapFixture, { send() {} }).querySelector("svg");
  assert.equal(map.getAttribute("view-box"), null);
});

test("a score reveal is announced instead of only drawn", () => {
  const node = renderWidget(
    { type: "quiz", title: "Quick", questions: [{ q: "1+1", options: ["2", "3"], answer: 0 }] },
    { send() {} },
  );
  const option = [...node.querySelectorAll(".nxw-opt")].find((o) => o.textContent.includes("2"));
  option.dispatchEvent(new window.Event("click", { bubbles: true }));
  const finish = [...node.querySelectorAll(".nxw-btn")].find((b) => /Finish quiz/.test(b.textContent));
  assert.ok(finish, "the quiz offers a finish control");
  finish.dispatchEvent(new window.Event("click", { bubbles: true }));
  const banner = node.querySelector(".nxw-banner");
  assert.ok(banner, "the score banner exists");
  assert.equal(banner.getAttribute("role"), "status");
  assert.equal(banner.getAttribute("aria-live"), "polite");
});
