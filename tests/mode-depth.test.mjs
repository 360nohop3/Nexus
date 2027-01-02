import test from "node:test";
import assert from "node:assert/strict";
import chat from "../src/pages/api/guest/chat.js";

// The Instant / Think / Deep pill sent `mode` and the route never read it, so
// the control changed the waiting animation and nothing else. It is now a real
// instruction in the system prompt, with a default temperature at each end.
const done = 'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n';

async function send(t, body) {
  process.env.ARENA_API_KEY = "fixture";
  for (const k of ["ARENA_BASE_URL", "NEXUS_ACCESS_KEY", "NEXUS_REQUIRE_ACCESS_KEY", "NEXUS_PUBLIC"])
    delete process.env[k];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts = {}) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body || "{}") });
    return new Response(done);
  });
  let out = "";
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(n) { this.statusCode = n; return this; },
    json(v) { out = JSON.stringify(v); },
    write(line) { this.headersSent = true; out += line; },
    end(line) { out += line || ""; },
  };
  await chat(
    {
      headers: { "x-nexus": "1" },
      method: "POST",
      body: {
        model: "mock",
        stream: true,
        messages: [
          { role: "system", content: "You are Nexus." },
          { role: "user", content: "Explain the plan." },
        ],
        ...body,
      },
    },
    res,
  );
  assert.equal(res.statusCode || 200, 200, out.slice(0, 200));
  return calls[0].body;
}

const system = (payload) =>
  (payload.messages.find((m) => m.role === "system") || {}).content || "";

test("Deep reaches the model as a real instruction", async (t) => {
  const payload = await send(t, { mode: "Deep" });
  assert.match(system(payload), /Depth: work this through/);
  assert.equal(payload.temperature, 0.5);
});

test("Instant asks for the short answer first", async (t) => {
  const payload = await send(t, { mode: "Instant" });
  assert.match(system(payload), /Depth: answer immediately and briefly/);
  assert.equal(payload.temperature, 0.4);
});

test("Think leaves the default prompt and temperature alone", async (t) => {
  const payload = await send(t, { mode: "Think" });
  assert.doesNotMatch(system(payload), /Depth:/);
  assert.equal(payload.temperature, undefined);
});

test("an explicit temperature outranks the mode default", async (t) => {
  const payload = await send(t, { mode: "Deep", temperature: 0.9 });
  assert.equal(payload.temperature, 0.9);
  assert.match(system(payload), /Depth: work this through/);
});

test("an unknown mode is ignored rather than guessed at", async (t) => {
  const payload = await send(t, { mode: "Ultra" });
  assert.doesNotMatch(system(payload), /Depth:/);
  assert.equal(payload.temperature, undefined);
});
