import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// The demo layer answered real prompts with scripted conversations, showed a
// made-up history, files and connectors, and faked commits. It is gone; the
// features that shared its helpers are not.
const page = fs.readFileSync("public/liquid-glass.html", "utf8");

test("the scripted conversation layer is gone", () => {
  for (const gone of [
    /\bconst DEMOS=/,
    /\bconst SCRIPTS=/,
    /async function autoplay\(/,
    /async function typeIn\(/,
    /\bconst HISTORY=\[/,
    /\bconst FILES=\[/,
    /\bconst CONN=\[/,
    /function loadChat\(/,
    /id="bDemo"/,
    /Another pass: the short version/,
    /Saved to Files \(demo\)/,
    /Demo still asks, to keep you safe/,
    /lib\/signup\.ts/,
  ])
    assert.doesNotMatch(page, gone, String(gone));
});

test("the composer can no longer fall back to an invented answer", () => {
  assert.match(page, /let converse=null;/);
  assert.match(page, /if\(typeof converse==='function'\) run\(\(\)=>converse\(text\)\);/);
  assert.match(page, /toast\('Chat is not ready yet — reload the page\.'/);
  // the quick actions send their prompt for real instead of playing a script
  assert.match(page, /const q=PROMPTS\[b\.dataset\.q\]; if\(!q\)return;/);
  assert.match(page, /if\(composer\.requestSubmit\) composer\.requestSubmit\(\);/);
  // "Try again" regenerates through the live path
  assert.match(page, /if\(t\.dataset\.act==='retry'\)\{e\.preventDefault\(\);if\(window\.pgRegenerate\)/);
});

test("the real features that shared those helpers still work", () => {
  for (const kept of [
    /function pgRenderHistory\(/,
    /function pgRenderFiles\(/,
    /async function pgRenderConnectors\(/,
    /function openSettings\(/,
    /function openDrawer\(/,
    /function files\(box,list\)/,
    /function actions\(box\)/,
    /function note\(box,t\)/,
    /async function buffering\(/,
    /async function openVoice\(/,
    /function pgPackHtml\(/,
    /window\.pgRestoreConvo=pgRestoreConvo/,
    /window\.pgRegenerate=pgRegenerate/,
  ])
    assert.match(page, kept, String(kept));
  // the drawer tabs are wired to the live renderers, not to fixtures
  assert.match(page, /if\(tab===2\) pgRenderConnectors\(\);/);
  assert.match(page, /else if\(tab===1\) pgRenderFiles\(\);/);
  assert.match(page, /else pgRenderHistory\(\);/);
  assert.match(page, /let pane=\(\)=>\{\};/);
});
