import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// The mic used to type out a fixed sentence ("Summarise this week's signups…")
// and paste it into the composer. Nothing had been said, and the text looked
// like a transcript. Dictation now comes from SpeechRecognition, and where the
// browser has none the button is removed instead of pretending.
const page = fs.readFileSync("public/liquid-glass.html", "utf8");

const headerBlock = (() => {
  const start = page.indexOf("const SpeechRec=window.SpeechRecognition");
  const end = page.indexOf("async function openVoice(){");
  assert.ok(start > 0 && end > start);
  return page.slice(start, end);
})();
const closeBlock = (() => {
  const start = page.indexOf("async function closeVoice(keep=true){");
  const end = page.indexOf("$('#bMic').onclick=openVoice;", start);
  assert.ok(start > 0 && end > start);
  return page.slice(start, end);
})();

function boot(speechSupported) {
  const mic = {
    style: {},
    attrs: {},
    hidden: false,
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
  };
  const window = speechSupported
    ? { SpeechRecognition: function SpeechRecognition() {} }
    : {};
  const $ = () => mic;
  const fn = new Function(
    "window",
    "$",
    `${headerBlock}\nreturn {SpeechRec, recognizer, saidFinal, heardInterim};`,
  )(window, $);
  return { ...fn, mic };
}

test("no invented transcript is left in the shell", () => {
  assert.doesNotMatch(page, /const HEARD=/);
  assert.doesNotMatch(page, /Summarise this week/);
  assert.doesNotMatch(page, /words=HEARD\.split/);
});

test("the mic is hidden where speech recognition does not exist", () => {
  const { mic, SpeechRec } = boot(false);
  assert.equal(SpeechRec, undefined);
  assert.equal(mic.style.display, "none");
  assert.equal(mic.hidden, true);
  assert.equal(mic.attrs["aria-hidden"], "true");
});

test("a supporting browser keeps the button", () => {
  const { mic, SpeechRec } = boot(true);
  assert.equal(typeof SpeechRec, "function");
  assert.equal(mic.style.display, undefined);
  assert.equal(mic.hidden, false);
});

async function closeVoiceWith({ said = "", interim = "", error = "", draft = "" } = {}) {
  const input = { value: draft };
  const grown = [];
  const toasts = [];
  const deps = {
    spring: async () => {},
    updaters: new Set(),
    voiceTick: () => {},
    voiceDrops: [],
    drops: new Set(),
    voice: { style: {}, _get: () => 1, _set() {} },
    app: { classList: { remove() {} } },
    input,
    grow: () => grown.push(input.value),
    toast: (message) => toasts.push(message),
    centre: () => ({ x: 0, y: 0 }),
    ripple: () => {},
    $: () => ({ style: {}, setAttribute() {} }),
    recognizer: { stop() {} },
    voiceOpen: true,
    voiceRun: 0,
    saidFinal: said,
    heardInterim: interim,
    lastSpeechError: error,
  };
  const fn = new Function(
    ...Object.keys(deps),
    `${closeBlock}\nreturn closeVoice(true);`,
  );
  await fn(...Object.values(deps));
  return { input, grown, toasts };
}

test("nothing heard means nothing typed", async () => {
  const { input, toasts } = await closeVoiceWith({});
  assert.equal(input.value, "");
  assert.deepEqual(toasts, []);
});

test("what was actually heard becomes the draft", async () => {
  const { input, grown } = await closeVoiceWith({
    said: "check the signup logs",
    interim: "from yesterday",
  });
  assert.equal(input.value, "check the signup logs from yesterday");
  assert.equal(grown.length, 1, "the composer grows to fit it");
});

test("a refused microphone says so and types nothing", async () => {
  const { input, toasts } = await closeVoiceWith({
    error: "Microphone permission was refused.",
  });
  assert.equal(input.value, "");
  assert.deepEqual(toasts, ["Microphone permission was refused."]);
});

test("dictation is added to the draft, not poured over it", async () => {
  const { input } = await closeVoiceWith({
    said: "and check the logs",
    draft: "Summarise this week",
  });
  assert.equal(input.value, "Summarise this week and check the logs");
});

test("a draft ending in a newline keeps the transcript on its own line", async () => {
  const { input } = await closeVoiceWith({ said: "second line", draft: "first line\n" });
  assert.equal(input.value, "first line\nsecond line");
});
