// Server-side chat runs.
//
// The shell persists its conversation (including unfinished runs) and,
// on reload, resubscribes to GET /api/runs/<id>/events for any run it
// marked remote. guest/chat therefore registers each streamed turn
// under the shell's run id and buffers every event: the direct NDJSON
// stream stays the live path, but the turn keeps executing (and keeps
// buffering) even if the browser disconnects, and a returning client
// resumes from the buffer via the runs endpoints.
//
// In-memory by design (single warm instance); entries expire after
// RUN_TTL_MS. Cross-instance durability needs the Phase 2 database.
const RUN_TTL_MS = 15 * 60 * 1000;
const MAX_RUNS = 50;
const MAX_EVENTS = 1000;
const MAX_ARTIFACTS = 20;
const store = globalThis.__nexusRuns || (globalThis.__nexusRuns = new Map());

function sweep(now = Date.now()) {
  for (const [id, run] of store) {
    if (now - (run.endedAt || run.createdAt) > RUN_TTL_MS) store.delete(id);
  }
  const finished = [...store.values()]
    .filter((r) => r.status !== "running")
    .sort(
      (a, b) => (a.endedAt || a.createdAt) - (b.endedAt || b.createdAt),
    );
  while (store.size >= MAX_RUNS && finished.length) {
    store.delete(finished.shift().id);
  }
}

export function createRun(id) {
  sweep();
  const existing = store.get(id);
  if (existing && existing.status === "running") return existing;
  const run = {
    id,
    status: "running", // running | completed | failed
    text: "",
    usage: null,
    error: null,
    seq: 0,
    events: [], // {seq, event} — artifact events excluded (see artifacts)
    artifacts: [], // {seq, name, mime, kind, data}
    awaitingApproval: null, // {seq, payload}
    aborted: false,
    createdAt: Date.now(),
    endedAt: null,
    waiters: new Set(),
  };
  store.set(id, run);
  return run;
}

export const getRun = (id) =>
  typeof id === "string" ? store.get(id) : undefined;

// The shell subscribes to the events stream as soon as a run is marked
// remote — which can be seconds before the chat POST creates the run
// (big attachments are prepared first). Wait briefly for the run to
// appear instead of answering "not found" to a run that does not
// exist *yet*. Resolves undefined on timeout or when shouldContinue
// goes false (client gone).
export async function waitForRun(
  id,
  { timeoutMs = 15000, pollMs = 200, shouldContinue } = {},
) {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  for (;;) {
    const run = getRun(id);
    if (run) return run;
    if (Date.now() >= deadline) return undefined;
    if (shouldContinue && !shouldContinue()) return undefined;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

function wake(run) {
  for (const fn of [...run.waiters]) fn();
  run.waiters.clear();
}

export function abortRun(id) {
  const run = getRun(id);
  if (!run) return false;
  run.aborted = true;
  wake(run);
  return true;
}

export function pushRunEvent(run, event) {
  if (
    !run ||
    run.status !== "running" ||
    !event ||
    typeof event !== "object"
  )
    return;
  run.seq += 1;
  const seq = run.seq;
  if (typeof event.delta === "string") run.text += event.delta;
  if (event.artifact && typeof event.artifact === "object") {
    // Artifacts ride the snapshot, not the event stream: the shell
    // merges streamed events into its persisted run state, and base64
    // payloads there would bloat/overflow its storage.
    run.artifacts.push({
      seq,
      name: String(event.artifact.name || "file"),
      mime: event.artifact.mime || null,
      kind: event.artifact.kind || null,
      data:
        typeof event.artifact.data === "string" ? event.artifact.data : null,
    });
    if (run.artifacts.length > MAX_ARTIFACTS) run.artifacts.shift();
    run.awaitingApproval = null;
    wake(run);
    return;
  }
  if (event.approval_required)
    run.awaitingApproval = { seq, payload: event.approval_required };
  else if (run.awaitingApproval) run.awaitingApproval = null;
  if (event.done) {
    run.status = "completed";
    run.usage = event.usage || null;
    run.endedAt = Date.now();
  } else if (event.error) {
    run.status = "failed";
    run.error = String(event.error);
    run.endedAt = Date.now();
  }
  run.events.push({ seq, event });
  if (run.events.length > MAX_EVENTS)
    run.events.splice(0, run.events.length - MAX_EVENTS);
  wake(run);
}

export const runLabel = (run) =>
  run.status === "completed"
    ? "Completed"
    : run.status === "failed"
      ? "Failed"
      : "Running";

export function runSnapshot(run) {
  return {
    id: run.id,
    status: runLabel(run),
    text: run.text,
    usage: run.usage,
    error: run.error,
    seq: run.seq,
    artifacts: run.artifacts.map((a) => ({ ...a })),
    awaitingApproval: run.awaitingApproval
      ? {
          seq: run.awaitingApproval.seq,
          payload: run.awaitingApproval.payload,
        }
      : null,
    aborted: run.aborted,
    createdAt: run.createdAt,
    endedAt: run.endedAt,
  };
}

// Resolves with buffered events after `afterSeq` (empty on timeout
// while still running) — the subscribe loop for the SSE endpoint.
export async function nextRunEvents(run, afterSeq, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const fresh = run.events.filter((e) => e.seq > afterSeq);
    if (fresh.length || run.status !== "running") return fresh;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return fresh;
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        run.waiters.delete(wakeUp);
        resolve();
      }, remaining);
      const wakeUp = () => {
        clearTimeout(timer);
        resolve();
      };
      run.waiters.add(wakeUp);
    });
  }
}
