import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseHTML } from "linkedom";
import { FIXTURES, FIXTURE_NAMES } from "./widget-fixtures.mjs";

// A refresh used to wipe the conversation (and with it every chart). These
// cover the three pieces that make a reload land back in the chat: the spec
// riding in the markup, self-contained chart ids, and the page wiring.

const { document, window } = parseHTML("<!doctype html><html><head></head><body></body></html>");
globalThis.document = document;
globalThis.Node = window.Node;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Event = window.Event;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const { renderWidget } = await import("../public/widgets.mjs");
const { drawChart } = await import("../public/charts.mjs");

const page = fs.readFileSync("public/liquid-glass.html", "utf8");

/* the page is inline scripts, so the restore helper is lifted out and run for
   real instead of being pattern-matched */
function lift(name) {
  const at = page.indexOf(`function ${name}(`);
  assert.ok(at > 0, `${name} missing from liquid-glass.html`);
  const body = page.slice(at, page.indexOf("\nfunction ", at));
  const factory = new Function(`let pgRestoreSeq=0;\n${body}\nreturn ${name};`);
  return factory();
}
const freshChartIds = lift("freshChartIds");

test("every widget carries its spec, so a saved chat can rebuild it", () => {
  let packed = 0;
  for (const name of FIXTURE_NAMES) {
    const spec = FIXTURES[name];
    const node = renderWidget(spec, {});
    assert.ok(node, `${name} did not render`);
    const raw = node.getAttribute("data-nxw-spec");
    assert.ok(raw, `${name} did not carry data-nxw-spec`);
    assert.deepEqual(JSON.parse(raw), spec, `${name} spec did not round-trip`);
    // and the restored spec renders the same thing again
    const again = renderWidget(JSON.parse(raw), {});
    assert.ok(again, `${name} did not re-render from its saved spec`);
    assert.equal(again.getAttribute("data-nxw"), node.getAttribute("data-nxw"));
    packed += 1;
  }
  assert.equal(packed, FIXTURE_NAMES.length);
});

test("a spec that is too big to store still renders", () => {
  const huge = {
    type: "compare", title: "Hosts",
    columns: Array.from({ length: 12 }, (_, i) => ({ name: `col${i}` })),
    rows: Array.from({ length: 40 }, (_, i) => ({ label: `row${i}`, values: Array.from({ length: 12 }, () => "yes indeed yes") })),
  };
  assert.ok(JSON.stringify(huge).length > 8000);
  const node = renderWidget(huge, {});
  assert.ok(node);
  assert.equal(node.getAttribute("data-nxw-spec"), null);
});

// an area chart fills through the gradient helper, so it carries real ids —
// bars and slices are flat fills now and correctly emit none
test("chart ids are unique per module load and self-contained", () => {
  const spec = { ...FIXTURES.chart, kind: "area" };
  const one = drawChart(spec, { doc: document, width: 340, height: 197, animate: true });
  const two = drawChart(spec, { doc: document, width: 340, height: 197, animate: true });
  const ids = (svg) => [...svg.querySelectorAll("[id]")].map((n) => n.id);
  const refs = (svg) => [...svg.querySelectorAll("*")]
    .flatMap((n) => [...n.attributes].map((a) => a.value))
    .join(" ").match(/url\(#([^)]+)\)/g) || [];
  assert.ok(ids(one).length > 0 && ids(two).length > 0);
  for (const id of ids(one)) assert.ok(!ids(two).includes(id), `${id} reused across renders`);
  for (const svg of [one, two]) {
    const own = ids(svg);
    for (const ref of refs(svg)) {
      assert.ok(own.includes(ref.slice(5, -1)), `${ref} does not resolve inside its own svg`);
    }
  }
  // real pixels as the intrinsic size: a missing stylesheet can't collapse it
  assert.equal(one.getAttribute("width"), "340");
  assert.equal(one.getAttribute("height"), "197");
  assert.match(one.getAttribute("viewBox"), /^0 0 340 197$/);
});

test("restored markup gets its own id space, so copies cannot collide", () => {
  const chart = drawChart({ ...FIXTURES.chart, kind: "area" }, { doc: document, width: 340, height: 197, animate: true }).outerHTML;
  const html = `<div class="msg">${chart}</div><div class="msg">${chart}</div>`;
  const out = freshChartIds(html);
  const ids = [...out.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const refs = [...out.matchAll(/url\(#([^)"]+)\)/g)].map((m) => m[1]);
  assert.ok(ids.length >= 2);
  assert.equal(new Set(ids).size, ids.length, "restored ids are not unique");
  for (const ref of refs) assert.ok(ids.includes(ref), `${ref} dangles after restore`);
  assert.ok(!/\sid="nxc/.test(out), "restored ids kept their original names");
  // two restores of the same chat must not share a space either
  const again = freshChartIds(html);
  const first = ids[0];
  assert.ok(!again.includes(`"${first}"`));
  // nothing to do on markup without svg
  assert.equal(freshChartIds("<p>hi</p>"), "<p>hi</p>");
});

test("the page saves, restores and resumes the conversation", () => {
  // save: widget markup is dropped, the spec stays, the cut lands between tags
  assert.match(page, /html:pgPackHtml\(\)/);
  assert.match(page, /root\.querySelectorAll\('\[data-nxw-spec\]'\)\.forEach\(card=>\{ card\.innerHTML=''; \}\)/);
  // the stored copy keeps the NEWEST messages that fit, not the oldest bytes
  assert.match(page, /function pgPackNodes\(nodes,max=PG_PACK_MAX\)/);
  assert.match(page, /for\(let i=nodes\.length-1;i>=0;i--\)/);
  assert.match(page, /if\(keep\.length && total\+piece\.length>max\) break;/);
  // restore: one path, ids normalised, context and widgets brought back
  assert.match(page, /thread\.innerHTML=freshChartIds\(c\.html\)/);
  assert.match(page, /pgMsgs=Array\.isArray\(c\.msgs\)\?c\.msgs\.slice\(\):\[\]/);
  assert.match(page, /window\.pgReviveWidgets\(thread\)/);
  assert.match(page, /window\.pgRestoreConvo=pgRestoreConvo/);
  // both history surfaces use it
  assert.match(page, /closeSheet\(\); pgRestoreConvo\(c\);/);
  assert.match(page, /if\(!window\.pgRestoreConvo\|\|!window\.pgRestoreConvo\(c\)\) return;/);
  // boot picks the last chat back up
  assert.match(page, /setTimeout\(pgResumeLast,1200\)/);
  assert.match(page, /if\(thread\.children\.length\) return;/);
  assert.match(page, /7\*864e5/);
  // a deliberate "new chat" must not be undone by the next reload
  assert.match(page, /sessionStorage\.setItem\('nxFresh','1'\)/);
  assert.match(page, /sessionStorage\.getItem\('nxFresh'\)==='1'/);
  assert.match(page, /sessionStorage\.removeItem\('nxFresh'\)/);
  // and the widgets module rebuilds a restored card in place
  assert.match(page, /window\.pgReviveWidgets=pgReviveWidgets/);
  assert.match(page, /card\.replaceWith\(fresh\)/);
});
