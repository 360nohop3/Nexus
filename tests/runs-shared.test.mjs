import test from "node:test";
import assert from "node:assert/strict";

// Resumable runs and cancel used to live only in one process's memory, so on
// Vercel a reload that landed on another instance answered "Run not found" and
// a cancel went to an instance that had never heard of the run. The run store
// now mirrors itself into shared storage whenever one is configured; these
// tests stand in a fake shared store for the database and prove that a second
// instance can find the run, follow its events and cancel it.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// the contract lib/runs.mjs expects of the database adapter
function memoryAdapter() {
  const runs = new Map();
  const eventRows = new Map();
  return {
    runs,
    eventRows,
    async create(id) {
      runs.set(id, {
        id, status: "running", text: "", usage: null, error: null,
        aborted: false, awaitingApproval: null, artifacts: [], seq: 0,
        createdAt: Date.now(), endedAt: null,
      });
      eventRows.set(id, []);
    },
    async appendEvents(id, rows) {
      const list = eventRows.get(id) || [];
      for (const row of rows) {
        if (list.some((e) => e.seq === row.seq)) continue;
        list.push({ seq: row.seq, event: row.event });
        list.sort((a, b) => a.seq - b.seq);
      }
      eventRows.set(id, list);
    },
    async saveRun(state) {
      const row = runs.get(state.id) || { id: state.id };
      runs.set(state.id, {
        ...row,
        status: state.status,
        text: state.text,
        usage: state.usage,
        error: state.error,
        aborted: !!state.aborted,
        awaitingApproval: state.awaitingApproval,
        artifacts: state.artifacts || [],
        seq: state.seq,
        endedAt: state.endedAt,
      });
    },
    async read(id) {
      return runs.get(id) || null;
    },
    async events(id, afterSeq) {
      return (eventRows.get(id) || []).filter((row) => row.seq > afterSeq);
    },
    async abort(id) {
      const row = runs.get(id);
      if (row) row.aborted = true;
    },
  };
}

// two module instances stand in for two Vercel instances
async function twoInstances() {
  const adapter = memoryAdapter();
  const A = await import("../src/lib/runs.mjs");
  A.setRunStore(adapter);
  delete globalThis.__nexusRuns; // instance B starts with cold memory
  const B = await import(`../src/lib/runs.mjs?instance=b-${Date.now()}`);
  B.setRunStore(adapter);
  return { A, B, adapter };
}

test("a run made on one instance is readable on another", async () => {
  const { A, B, adapter } = await twoInstances();
  const run = A.createRun("shared-1");
  A.pushRunEvent(run, { delta: "Hel" });
  A.pushRunEvent(run, { delta: "lo" });
  await sleep(400);

  assert.equal(adapter.runs.get("shared-1").text, "Hello");
  const fromB = await B.loadRun("shared-1");
  assert.ok(fromB, "the second instance finds the run");
  assert.equal(fromB.text, "Hello");
  assert.equal(fromB.status, "running");
  assert.equal(fromB.seq, 2);

  const snap = B.runSnapshot(fromB);
  assert.equal(snap.status, "Running");
  assert.equal(snap.text, "Hello");
});

test("events and completion cross instances", async () => {
  const { A, B } = await twoInstances();
  const run = A.createRun("shared-2");
  A.pushRunEvent(run, { delta: "one" });
  await sleep(400);
  const fromB = await B.loadRun("shared-2");

  A.pushRunEvent(run, { delta: " two" });
  const fresh = await B.nextRunEvents(fromB, fromB.seq, 3000);
  assert.deepEqual(fresh.map((e) => e.seq), [2]);
  assert.equal(fresh[0].event.delta, " two");
  assert.equal(fromB.text, "one two", "the snapshot text follows the shared stream");

  A.pushRunEvent(run, { done: true, usage: { total_tokens: 7 } });
  const end = await B.nextRunEvents(fromB, 2, 3000);
  assert.equal(end.at(-1).event.done, true);
  assert.equal(fromB.status, "completed");
  assert.equal(fromB.usage.total_tokens, 7);
});

test("cancelling on one instance stops the run streamed on the other", async () => {
  const { A, B } = await twoInstances();
  const run = A.createRun("shared-3");
  A.pushRunEvent(run, { delta: "working" });
  await sleep(400);
  await B.loadRun("shared-3");

  await B.abortRunShared("shared-3");
  // the instance that owns the turn notices on its next pass
  await A.nextRunEvents(run, run.seq, 1200);
  assert.equal(run.aborted, true);
});

test("without shared storage the store is still one process's memory", async () => {
  const A = await import("../src/lib/runs.mjs?instance=local");
  A.setRunStore(null);
  const run = A.createRun("local-only");
  A.pushRunEvent(run, { delta: "hi" });
  assert.equal(A.getRun("local-only").text, "hi");
  assert.equal(await A.loadRun("never-created"), undefined);
  delete process.env.DATABASE_URL;
  delete process.env.NEON_CONNECTION_STRING;
  assert.equal(A.getRun("never-created"), undefined);
});

test("a storage failure is retried and no event is lost", async () => {
  const adapter = memoryAdapter();
  let fail = 2; // the first two writes are refused
  const flaky = {
    ...adapter,
    async create(id) {
      if (fail-- > 0) throw Error("database is restarting");
      return adapter.create(id);
    },
    async appendEvents(id, rows) {
      if (fail-- > 0) throw Error("database is restarting");
      return adapter.appendEvents(id, rows);
    },
  };
  const { createRun, pushRunEvent } = await import("../src/lib/runs.mjs?instance=flaky");
  const A = await import(`../src/lib/runs.mjs?instance=flaky-${Date.now()}`);
  A.setRunStore(flaky);
  const run = A.createRun("retry-1");
  A.pushRunEvent(run, { delta: "kept" });
  await sleep(400);
  A.pushRunEvent(run, { delta: " too" });
  await sleep(2500); // two refused writes, then the backoff succeeds
  assert.equal(adapter.runs.get("retry-1").text, "kept too");
  assert.equal((adapter.eventRows.get("retry-1") || []).length, 2);
});
