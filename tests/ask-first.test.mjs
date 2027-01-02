import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// "Ask before committing" only showed a toast: it never changed what happened,
// and auto-approve ran the write anyway. It is now a stored preference that
// outranks auto-approve, and the approval card is always shown while it is on.
const page = fs.readFileSync("public/liquid-glass.html", "utf8");

const block = (() => {
  const start = page.indexOf("let pgAskFirstOn=");
  const end = page.indexOf("async function pgLoadAccount(){", start);
  assert.ok(start > 0 && end > start);
  return page.slice(start, end);
})();

function load(stored) {
  const saved = {};
  const localStorage = {
    getItem: (key) => (key in saved ? saved[key] : null),
    setItem: (key, value) => {
      saved[key] = String(value);
    },
  };
  if (stored !== undefined) saved["nexus-premium-ask-first"] = stored;
  const api = new Function(
    "localStorage",
    `${block}\nreturn {pgAskFirst, pgSetAskFirst};`,
  )(localStorage);
  return { ...api, saved };
}

test("asking first is the default", () => {
  const { pgAskFirst } = load();
  assert.equal(pgAskFirst(), true);
});

test("turning it off is remembered, turning it back on is too", () => {
  const { pgAskFirst, pgSetAskFirst, saved } = load();
  pgSetAskFirst(false);
  assert.equal(pgAskFirst(), false);
  assert.equal(saved["nexus-premium-ask-first"], "0");
  pgSetAskFirst(true);
  assert.equal(pgAskFirst(), true);
  assert.equal(saved["nexus-premium-ask-first"], "1");
});

test("a stored off switch is honoured on the next visit", () => {
  const { pgAskFirst } = load("0");
  assert.equal(pgAskFirst(), false);
});

test("auto-approve only runs when asking first is off", () => {
  const branch = page.slice(
    page.indexOf("if(ap.connector&&ap.autoApprovable!==false"),
    page.indexOf("setTimeout(()=>decide('approve'),700)"),
  );
  assert.ok(branch.length > 0, "the auto-approve branch exists");
  assert.match(branch, /!pgAskFirst\(\)&&pgAutoOn\(ap\.connector\)/);
  // and the switch now says something and stores it
  assert.match(page, /toggle\('sAsk',\(on\)=>\{ pgSetAskFirst\(on\);/);
  assert.doesNotMatch(page, /Demo still asks, to keep you safe/);
});
