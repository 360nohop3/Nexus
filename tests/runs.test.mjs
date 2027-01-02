import assert from "node:assert/strict";
import fs from "node:fs";
import { Readable } from "node:stream";
import test from "node:test";
import {
  abortRun,
  createRun,
  getRun,
  nextRunEvents,
  pushRunEvent,
  runSnapshot,
  waitForRun,
} from "../src/lib/runs.mjs";
import chat from "../src/pages/api/guest/chat.js";
import snapshotRoute from "../src/pages/api/runs/[id].js";
import cancelRoute from "../src/pages/api/runs/[id]/cancel.js";
import eventsRoute from "../src/pages/api/runs/[id]/events.js";

delete process.env.NEXUS_ACCESS_KEY;
delete process.env.NEXUS_REQUIRE_ACCESS_KEY;

const uid = (n) => `test-run-${n}-${Date.now()}`;

test("run registry buffers text, artifacts and terminal state", async () => {
  const run = createRun(uid(1));
  pushRunEvent(run, { delta: "Hel" });
  pushRunEvent(run, { delta: "lo" });
  pushRunEvent(run, {
    artifact: { name: "a.txt", data: "aGk=", mime: "text/plain" },
  });
  pushRunEvent(run, { approval_required: { id: "ap-1", tool: "x" } });
  let snap = runSnapshot(run);
  assert.equal(snap.status, "Running");
  assert.equal(snap.text, "Hello");
  assert.equal(snap.artifacts.length, 1);
  assert.equal(snap.artifacts[0].data, "aGk=");
  assert.equal(snap.awaitingApproval.payload.id, "ap-1");
  // Artifact events are not replayed as stream events (shell state
  // must never ingest base64 payloads); deltas are.
  assert.equal(
    run.events.some((e) => e.event.artifact),
    false,
  );
  pushRunEvent(run, { delta: "!" });
  snap = runSnapshot(run);
  assert.equal(snap.awaitingApproval, null);
  pushRunEvent(run, { done: true, usage: { total_tokens: 3 } });
  snap = runSnapshot(run);
  assert.equal(snap.status, "Completed");
  assert.equal(snap.text, "Hello!");
  assert.equal(snap.usage.total_tokens, 3);
  // Terminal runs ignore late events.
  pushRunEvent(run, { delta: "late" });
  assert.equal(runSnapshot(run).text, "Hello!");
  // Buffered replay after a seq watermark.
  const fresh = await nextRunEvents(run, 0, 10);
  assert.ok(fresh.length >= 2);
  assert.equal(getRun("no-such-run"), undefined);
});

test("nextRunEvents wakes when a new event lands", async () => {
  const run = createRun(uid(2));
  const waiting = nextRunEvents(run, 0, 2000);
  setTimeout(() => pushRunEvent(run, { delta: "hi" }), 20);
  const fresh = await waiting;
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].event.delta, "hi");
});

test("abortRun flags the run so the turn unwinds at next emit", () => {
  const run = createRun(uid(3));
  assert.equal(abortRun(run.id), true);
  assert.equal(run.aborted, true);
  assert.equal(abortRun("no-such-run"), false);
});

function fakeRes() {
  return {
    statusCode: 200,
    headers: {},
    destroyed: false,
    written: [],
    ended: false,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(n) {
      this.statusCode = n;
      return this;
    },
    write(s) {
      this.written.push(s);
      return true;
    },
    end(v) {
      this.ended = true;
      if (v !== undefined) this.written.push(v);
    },
    json(v) {
      this.body = v;
    },
    on() {},
  };
}
function fakeReq({ method = "GET", id, body } = {}) {
  const req = Object.assign(
    Readable.from([Buffer.from(body ? JSON.stringify(body) : "")]),
    {
      method,
      headers: { host: "localhost", "x-nexus": "1" },
      query: id ? { id } : {},
      body,
    },
  );
  return req;
}

test("snapshot route: 404 shape for unknown, snapshot for known", async () => {
  let res = fakeRes();
  await snapshotRoute(fakeReq({ id: "missing-run" }), res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "Run not found");

  const run = createRun(uid(4));
  pushRunEvent(run, { delta: "abc" });
  res = fakeRes();
  await snapshotRoute(fakeReq({ id: run.id }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.status, "Running");
  assert.equal(res.body.text, "abc");
});

test("cancel route acknowledges and flags known runs", async () => {
  const run = createRun(uid(5));
  let res = fakeRes();
  await cancelRoute(
    fakeReq({ method: "POST", id: run.id, body: {} }),
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(run.aborted, true);
  res = fakeRes();
  await cancelRoute(
    fakeReq({ method: "POST", id: "missing-run", body: {} }),
    res,
  );
  assert.equal(res.statusCode, 200);
});

test("events route replays a finished run as SSE snapshot + events", async () => {
  const run = createRun(uid(6));
  pushRunEvent(run, { delta: "par" });
  pushRunEvent(run, { delta: "tial" });
  pushRunEvent(run, { done: true, usage: { total_tokens: 1 } });
  const res = fakeRes();
  await eventsRoute(fakeReq({ id: run.id }), res);
  const out = res.written.join("");
  assert.match(res.headers["Content-Type"], /text\/event-stream/);
  assert.match(out, /"status":"Completed","text":"partial"/);
  assert.equal(res.ended, true);
});

test("waitForRun finds a late-created run and times out cleanly", async () => {
  const id = uid(60);
  const waiting = waitForRun(id, { timeoutMs: 2000, pollMs: 10 });
  setTimeout(() => {
    const run = createRun(id);
    pushRunEvent(run, { delta: "late" });
  }, 30);
  const run = await waiting;
  assert.equal(run?.id, id);
  assert.equal(
    await waitForRun(uid(61), { timeoutMs: 30, pollMs: 10 }),
    undefined,
  );
});

test("events route: unknown run gets a retryable 404, never a terminal Failed SSE", async (t) => {
  process.env.NEXUS_RUN_WAIT_MS = "20";
  t.after(() => delete process.env.NEXUS_RUN_WAIT_MS);
  const res = fakeRes();
  await eventsRoute(fakeReq({ id: "missing-run" }), res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "Run not found");
  assert.equal(res.written.join(""), "");
});

test("events route waits for a run created after subscribing (big-task race)", async (t) => {
  process.env.NEXUS_RUN_WAIT_MS = "3000";
  t.after(() => delete process.env.NEXUS_RUN_WAIT_MS);
  const id = uid(62);
  const res = fakeRes();
  const pending = eventsRoute(fakeReq({ id }), res);
  setTimeout(() => {
    const run = createRun(id);
    pushRunEvent(run, { delta: "arrived" });
    pushRunEvent(run, { done: true, usage: { total_tokens: 1 } });
  }, 40);
  await pending;
  const out = res.written.join("");
  assert.match(out, /"status":"Completed","text":"arrived"/);
  assert.equal(res.ended, true);
});

test("a chat turn keeps completing after the client disconnects", async (t) => {
  process.env.ARENA_API_KEY = "fixture";
  t.after(() => delete process.env.ARENA_API_KEY);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [{ message: { content: "still finished the job" } }],
    }),
  );
  const runId = uid(7);
  const res = fakeRes();
  const realWrite = res.write.bind(res);
  res.write = (s) => {
    const r = realWrite(s);
    res.destroyed = true; // browser navigated away mid-stream
    return r;
  };
  const req = fakeReq({
    method: "POST",
    body: {
      model: "mock",
      stream: true,
      runId,
      messages: [{ role: "user", content: "hello" }],
    },
  });
  await chat(req, res);
  const snap = runSnapshot(getRun(runId));
  assert.equal(snap.status, "Completed");
  assert.match(snap.text, /still finished the job/);
});

test("client wiring: runId, remote flip, resume poller, server cancel", () => {
  const nexus = fs.readFileSync("public/nexus.js", "utf8");
  assert.match(nexus, /body\.runId = id/);
  assert.match(nexus, /update\(id, \{ remote: true \}\)/);
  assert.match(nexus, /nexus-active-run/);
  assert.match(nexus, /async function resumeActiveRun\(\)/);
  assert.match(nexus, /"\/api\/runs\/" \+ encodeURIComponent\(id\) \+ "\/cancel"/);
  assert.match(nexus, /snap\.awaitingApproval/);
  // Live-run guard: the shell's background events subscription is
  // answered locally while this page owns the run, so it can never
  // lock a still-running big task into Failed.
  assert.match(nexus, /localLiveRuns/);
  assert.match(nexus, /trackLocalRun\(id\)/);
  assert.match(nexus, /settleLocalRun\(id, liveOutcome\)/);
  assert.match(nexus, /localRunEventsResponse/);
  assert.match(nexus, /missingPolls >= 24/);
  const chatSrc = fs.readFileSync("src/pages/api/guest/chat.js", "utf8");
  assert.match(chatSrc, /pushRunEvent\(run, event\)/);
  assert.match(chatSrc, /if \(run\) return;/);
  const sw = fs.readFileSync("public/sw.js", "utf8");
  assert.match(sw, /nexus-shell-v52-cancel-and-write-safety-8zroeQs/);
});
