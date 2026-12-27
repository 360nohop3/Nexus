import test from "node:test";
import assert from "node:assert/strict";
import {
  WIDGET_TYPES, WIDGET_NAMES, normalizeWidget, parseWidgets, stripWidgets,
  widgetSpecs, parseWidgetJson, createWidgetStream, MAX_WIDGETS,
} from "../public/widgets-schema.mjs";
import { FIXTURES, FIXTURE_NAMES } from "./widget-fixtures.mjs";

test("every widget type has a fixture and normalises", () => {
  assert.deepEqual(FIXTURE_NAMES.sort(), WIDGET_NAMES.slice().sort());
  for (const [type, fixture] of Object.entries(FIXTURES)) {
    const normal = normalizeWidget(fixture);
    assert.ok(normal, `${type} normalised to null`);
    assert.equal(normal.type, type);
  }
});

test("normalisation caps and drops junk fields", () => {
  const long = normalizeWidget({ type: "chips", options: ["x".repeat(500), "ok"] });
  assert.equal(long.options[0].label.length, 160);
  assert.equal(long.type, "chips");

  const huge = normalizeWidget({ type: "poll", options: Array.from({ length: 30 }, (_, i) => `o${i}`) });
  assert.equal(huge.options.length, 10);

  assert.equal(normalizeWidget({ type: "poll", options: ["only one"] }), null);
  assert.equal(normalizeWidget({ type: "nope" }), null);
  assert.equal(normalizeWidget(null), null);
  assert.equal(normalizeWidget([1, 2]), null);
  assert.equal(normalizeWidget("poll"), null);
});

test("numeric and structural fields are coerced or refused", () => {
  const rating = normalizeWidget({ type: "rating", scale: 99 });
  assert.equal(rating.scale, 5, "scale out of range falls back to 5");
  assert.equal(normalizeWidget({ type: "rating", scale: 7 }).scale, 7);

  const chart = normalizeWidget({
    type: "chart", kind: "nonsense",
    series: [{ name: "a", points: [[0, 4], [1, 9]] }],
  });
  assert.equal(chart.kind, "line");
  assert.deepEqual(chart.series[0].values, [4, 9]);
  assert.equal(chart.categories.length, 2);

  assert.equal(normalizeWidget({ type: "chart", series: [] }), null);
  assert.equal(normalizeWidget({ type: "conceptmap", nodes: [{ id: "a", label: "A" }] }), null);
  const map = normalizeWidget({ type: "map", points: [{ name: "bad", lat: 999, lng: 0 }, { name: "ok", lat: 1, lng: 2 }] });
  assert.equal(map.points.length, 1);
  assert.equal(map.points[0].name, "ok");
});

test("unsafe URLs are never accepted as media sources", () => {
  assert.equal(normalizeWidget({ type: "imagevariants", images: [{ label: "x", src: "javascript:alert(1)" }] }), null);
  const product = normalizeWidget({
    type: "products",
    items: [{ name: "n", url: "javascript:alert(1)", image: "data:text/html,<script>" }],
  });
  assert.equal(product.items[0].url, undefined);
  assert.equal(product.items[0].image, undefined);
  const audio = normalizeWidget({ type: "audio", src: "javascript:alert(1)", transcript: "hi" });
  assert.equal(audio.src, undefined);
  assert.equal(audio.transcript, "hi");
});

test("conceptmap edges only connect known nodes", () => {
  const map = normalizeWidget({
    type: "conceptmap",
    nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    edges: [["a", "b", "to"], ["a", "zzz"], { from: "b", to: "a" }],
  });
  assert.equal(map.edges.length, 2);
  assert.equal(map.edges[0].label, "to");
});

test("parseWidgetJson tolerates fences noise and trailing commas", () => {
  assert.ok(parseWidgetJson('{"type":"chips","options":["a","b"],}'));
  assert.ok(parseWidgetJson('here you go: {"type":"chips","options":["a","b"]} thanks'));
  assert.equal(parseWidgetJson("not json at all"), null);
  assert.equal(parseWidgetJson("```json\n{}\n```"), null);
});

test("parseWidgets splits text and widgets in order", () => {
  const reply = [
    "Here is a quick poll.",
    "```nexus-widget",
    '{"type":"poll","title":"T","options":["A","B"]}',
    "```",
    "And the reason: it keeps the answer honest.",
  ].join("\n");
  const segments = parseWidgets(reply);
  assert.equal(segments.length, 3);
  assert.equal(segments[0].kind, "text");
  assert.match(segments[0].text, /quick poll/);
  assert.equal(segments[1].kind, "widget");
  assert.equal(segments[1].spec.type, "poll");
  assert.equal(segments[2].kind, "text");
  assert.match(segments[2].text, /keeps the answer honest/);
});

test("a malformed widget block disappears instead of leaking JSON", () => {
  const reply = 'Text before\n```nexus-widget\n{not json}\n```\ntext after';
  assert.equal(widgetSpecs(reply).length, 0);
  const stripped = stripWidgets(reply);
  assert.doesNotMatch(stripped, /nexus-widget/);
  assert.match(stripped, /Text before/);
  assert.match(stripped, /text after/);
});

test("an unclosed fence is stripped mid-stream", () => {
  const partial = 'Answer so far\n```nexus-widget\n{"type":"poll","opt';
  assert.equal(stripWidgets(partial), "Answer so far");
});

test("widget count is capped per reply", () => {
  const many = Array.from({ length: 10 }, () =>
    '```nexus-widget\n{"type":"chips","options":["a","b"]}\n```').join("\n");
  assert.equal(widgetSpecs(many).length, MAX_WIDGETS);
});

test("stream filter hides fences split across many chunks", () => {
  const seen = [];
  const filter = createWidgetStream((spec) => seen.push(spec));
  const chunks = [
    "Sure — ", "here is the ", "poll:\n``", "`nexus-wid", 'get\n{"type":"poll",',
    '"title":"T","options":["A","B"]}', "\n``", "`\nThen the ", "reason.",
  ];
  let visible = "";
  for (const chunk of chunks) visible += filter.push(chunk);
  visible += filter.end();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].type, "poll");
  assert.doesNotMatch(visible, /nexus-widget|"type"/);
  assert.match(visible, /here is the poll/);
  assert.match(visible, /Then the reason/);
});

test("stream filter keeps ordinary text intact", () => {
  const filter = createWidgetStream(() => {});
  let visible = filter.push("Just a normal answer about ```code fences``` in markdown.");
  visible += filter.push(" More text.");
  visible += filter.end();
  assert.match(visible, /normal answer/);
  assert.match(visible, /More text/);
  assert.match(visible, /```code fences```/, "non-widget fences are preserved");
});

test("the prompt catalogue matches the schema", async () => {
  const { widgetPrompt } = await import("../src/lib/widget-prompt.mjs");
  const text = widgetPrompt();
  for (const name of WIDGET_NAMES) assert.match(text, new RegExp(`\\b${name}\\b`), name);
  assert.match(text, /nexus-widget/);
  assert.ok(Object.keys(WIDGET_TYPES).length >= 34);
});
