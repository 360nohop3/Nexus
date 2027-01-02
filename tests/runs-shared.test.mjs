import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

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
      state.updatedAt = Date.now();
      runs.set(state.id, {
        ...row,
        status: state.status,
        text: state.text,
        usage: state.usage,
        error: state.error,
        aborted: !!(row.aborted || state.aborted),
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
    async prune(cutoff) {
      let removed = 0;
      for (const [id, row] of runs) {
        const when = row.endedAt || row.updatedAt || row.createdAt || 0;
        if (when >= cutoff) continue;
        runs.delete(id);
        eventRows.delete(id);
        removed += 1;
      }
      return removed;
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

/* ── cross-instance cancel, serialised writes, artifacts, pruning ─────── */

const src = fs.readFileSync(new URL("../src/lib/runs.mjs", import.meta.url), "utf8");

test("the SQL never clears a cancellation that another instance set", () => {
  // saveRun must OR the stored flag in, and create() must leave it alone on
  // conflict: the generating instance holds aborted=false and would otherwise
  // wipe the cancel on its very next write.
  assert.match(src, /aborted = nexus_runs\.aborted OR \$7/);
  const createSql = src.slice(src.indexOf("create: (id) =>"), src.indexOf("appendEvents:"));
  const conflict = createSql.slice(createSql.indexOf("ON CONFLICT (id) DO UPDATE SET"));
  assert.ok(conflict.length > 0);
  assert.doesNotMatch(
    conflict,
    /aborted/,
    "the conflict branch must not reset aborted",
  );
});

test("the generating instance polls the shared flag and stops", async () => {
  const { A, B, adapter } = await twoInstances();
  const run = A.createRun("cancel-1");
  A.pushRunEvent(run, { delta: "working" });
  await sleep(400);

  await B.abortRunShared("cancel-1");
  assert.equal(adapter.runs.get("cancel-1").aborted, true, "the call is recorded");
  assert.equal(run.aborted, false, "the generator has not looked yet");

  A.pushRunEvent(run, { delta: "+" });
  await sleep(400);
  assert.equal(run.aborted, true, "the generator picked the cancel up");
  assert.equal(
    adapter.runs.get("cancel-1").aborted,
    true,
    "and its own write did not clear it",
  );
});

test("only one write per run is in flight, so an older save cannot land last", async () => {
  const adapter = memoryAdapter();
  let inFlight = 0;
  let maxInFlight = 0;
  const waiting = [];
  const gated = {
    ...adapter,
    async saveRun(state) {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => waiting.push(resolve));
      try {
        await adapter.saveRun(state);
      } finally {
        inFlight -= 1;
      }
    },
  };
  const A = await import(`../src/lib/runs.mjs?single-flight-${Date.now()}`);
  A.setRunStore(gated);
  try {
    const run = A.createRun("serial-1");
    A.pushRunEvent(run, { delta: "first" });
    await sleep(400); // flush #1 is now blocked inside saveRun
    A.pushRunEvent(run, { delta: " second" });
    await sleep(500); // a second flush wanted to start
    assert.equal(maxInFlight, 1, "a second flush must wait for the first");
    for (let i = 0; i < 6; i += 1) {
      while (waiting.length) waiting.shift()();
      await sleep(350);
    }
    assert.equal(run.seq, 2);
    assert.equal(adapter.runs.get("serial-1").text, "first second");
    assert.equal(
      (adapter.eventRows.get("serial-1") || []).length,
      2,
      "no event is dropped by overlapping flushes",
    );
  } finally {
    while (waiting.length) waiting.shift()();
  }
});

test("loading a run counts each artifact once", async () => {
  const { A, B } = await twoInstances();
  const run = A.createRun("art-1");
  A.pushRunEvent(run, { delta: "here is the file" });
  A.pushRunEvent(run, {
    artifact: { name: "a.txt", data: "aGk=", mime: "text/plain" },
  });
  await sleep(400);
  const fromB = await B.loadRun("art-1");
  assert.equal(fromB.artifacts.length, 1, "the row already carries it");
  assert.equal(fromB.artifacts[0].name, "a.txt");
  assert.equal(fromB.text, "here is the file");
});

test("expired runs are deleted from shared storage, at most once a minute", async () => {
  const adapter = memoryAdapter();
  const cutoffs = [];
  const pruning = {
    ...adapter,
    async prune(cutoff) {
      cutoffs.push(cutoff);
      return adapter.prune(cutoff);
    },
  };
  const A = await import(`../src/lib/runs.mjs?prune-${Date.now()}`);
  A.setRunStore(pruning);

  await adapter.create("stale-1");
  const stale = adapter.runs.get("stale-1");
  stale.endedAt = Date.now() - 60 * 60 * 1000;
  stale.updatedAt = stale.endedAt;
  adapter.eventRows.set("stale-1", [{ seq: 1, event: { delta: "old" } }]);

  A.createRun("fresh-1");
  await sleep(300);
  assert.equal(cutoffs.length, 1, "the sweep reaches shared storage");
  const age = Date.now() - cutoffs[0];
  assert.ok(age > 14 * 60 * 1000 && age < 16 * 60 * 1000, `cutoff ${age} ms`);
  assert.equal(adapter.runs.has("stale-1"), false, "the expired row is gone");
  assert.equal(adapter.eventRows.has("stale-1"), false, "and so are its events");
  assert.equal(adapter.runs.has("fresh-1"), true, "a live run is untouched");

  A.createRun("fresh-2");
  await sleep(200);
  assert.equal(cutoffs.length, 1, "no second sweep inside the same minute");
});

test("the SQL deletes events before the rows they belong to", () => {
  const pruneAt = src.indexOf("prune:");
  assert.ok(pruneAt > 0, "the shared store has a prune step");
  const body = src.slice(pruneAt);
  assert.match(body, /DELETE FROM nexus_run_events/);
  assert.match(body, /DELETE FROM nexus_runs/);
  assert.ok(
    body.indexOf("DELETE FROM nexus_run_events") <
      body.indexOf("DELETE FROM nexus_runs"),
    "orphan events must not outlive their runs",
  );
  assert.match(body, /COALESCE\(ended_at, updated_at\)/);
});
