import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// The history pane is the only way back to a past conversation, so its controls
// are checked as source structure: search across everything, rename in place,
// pin above the five-row fold, delete on a second tap.
const html = fs.readFileSync("public/liquid-glass.html", "utf8");

test("search covers titles and what was said, and escapes what it prints", () => {
  assert.match(html, /function pgHistoryMatches\(c,q\)\{/);
  assert.match(html, /if\(String\(c\.title\|\|''\)\.toLowerCase\(\)\.includes\(q\)\) return true;/);
  assert.match(html, /return \(Array\.isArray\(c\.msgs\)\?c\.msgs:\[\]\)\.some\(m=>m&&typeof m\.content==='string'&&m\.content\.toLowerCase\(\)\.includes\(q\)\);/);
  assert.match(html, /let pgHistoryAll=false, pgHistoryQuery='';/);
  // a search shows every match, not the five-row fold
  assert.match(html, /const cap=q\|\|pgHistoryAll\?matched\.length:Math\.min\(PG_HISTORY_SHOWN,matched\.length\);/);
  assert.match(html, /placeholder="Search chats" aria-label="Search chats" value="\$\{esc\(pgHistoryQuery\)\}"/);
  assert.match(html, /No chat matches “\$\{esc\(pgHistoryQuery\.trim\(\)\)\}”\./);
});

test("typing in the search keeps the caret where the person left it", () => {
  assert.match(html, /pgHistoryQuery=search\.value;\n      const caret=search\.selectionStart;/);
  assert.match(html, /if\(again\)\{ again\.focus\(\); try\{ again\.setSelectionRange\(caret,caret\) \}catch\{\} \}/);
});

test("pinned chats sit above the fold and remember it", () => {
  assert.match(html, /const order=pgConvos\.map\(\(c,i\)=>\(\{c,i\}\)\)\.sort\(\(a,b\)=>\(b\.c\.pinned\?1:0\)-\(a\.c\.pinned\?1:0\)\);/);
  assert.match(html, /const g=c\.pinned\?'Pinned':group\(c\);/);
  assert.match(html, /c\.pinned=!c\.pinned;\n    pgSaveHistory\(\);/);
  assert.match(html, /<button type="button" class="hact" data-pin="\$\{i\}" aria-pressed="\$\{c\.pinned\?'true':'false'\}"/);
  assert.match(html, /\.hrow\.is-pinned \.item\{box-shadow:inset 2px 0 0 0 var\(--cyan\)\}/);
  // the icon exists in the sprite
  assert.match(html, /<symbol id="i-pin" viewBox="0 0 24 24">/);
});

test("rename edits the title in place and can be abandoned", () => {
  assert.match(html, /<button type="button" class="hact" data-rename="\$\{i\}" aria-label="Rename chat"/);
  assert.match(html, /const field=el\(`<input class="hrename" aria-label="Chat name">`\);/);
  assert.match(html, /if\(ev\.key==='Enter'\)\{ ev\.preventDefault\(\); finish\(true\); \}/);
  assert.match(html, /else if\(ev\.key==='Escape'\)\{ ev\.preventDefault\(\); finish\(false\); \}/);
  // the new name is what gets saved, and it cannot grow without limit
  assert.match(html, /if\(save&&value&&c\)\{ c\.title=value\.slice\(0,60\); pgSaveHistory\(\);/);
});

test("a search does not outlive the visit", () => {
  assert.match(html, /try\{ pgHistoryQuery=''; pgHistoryAll=false; \}catch\{\}\s+\/\/ declared later in this file/);
});

test("row actions never steal the tap that opens a chat", () => {
  // each action stops the click before the row's own handler
  assert.match(html, /\$\$\('\[data-pin\]',p\)\.forEach\(b=>b\.onclick=e=>\{\n    e\.stopPropagation\(\);/);
  assert.match(html, /\$\$\('\[data-rename\]',p\)\.forEach\(b=>b\.onclick=e=>\{\n    e\.stopPropagation\(\);/);
  // actions are quiet on a pointer device until the row is hovered
  assert.match(html, /@media\(hover:hover\)\{\.hrow \.hact\{opacity:0\}\.hrow:hover \.hact,\.hrow:focus-within \.hact\{opacity:\.55\}\}/);
});

/* ── F4: the local history can leave the browser ────────────────────────── */

test("history exports as JSON, and the button says what it will do", () => {
  assert.match(html, /function pgExportPayload\(\)\{/);
  assert.match(html, /chats:pgConvos\.map\(c=>\(\{/);
  assert.match(html, /msgs:Array\.isArray\(c\.msgs\)\?c\.msgs:\[\]/);
  assert.match(html, /function pgExportHistory\(\)\{/);
  assert.match(html, /a\.download='nexus-history-'\+new Date\(\)\.toISOString\(\)\.slice\(0,10\)\+'\.json';/);
  assert.match(html, /data-export aria-label="Export all chats as JSON"/);
  assert.match(html, /\$\$\('\[data-export\]',p\)\.forEach\(b=>b\.onclick=\(\)=>window\.pgExportHistory\(\)\);/);
  // the count is the real one, not a guess
  assert.match(html, /\$\{pgConvos\.length\} saved on this device/);
});
