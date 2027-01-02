import { accountsEnabled, dbQuery } from "./db.mjs";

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
// Entries expire after RUN_TTL_MS. Memory alone is per instance, and Vercel
// runs several: a run created on instance A was invisible to a resume or a
// cancel that landed on instance B. When the account database is configured
// every run is mirrored to nexus_runs / nexus_run_events and a memory miss is
// answered from there, so resuming and cancelling work wherever the request
// lands. Without a database the store stays per instance, as before.
const RUN_TTL_MS = 15 * 60 * 1000;
const MAX_RUNS = 50;
const MAX_EVENTS = 1000;
const MAX_ARTIFACTS = 20;
const MAX_SHARED_EVENTS = 500;
const store = globalThis.__nexusRuns || (globalThis.__nexusRuns = new Map());

/* ── shared storage ─────────────────────────────────────────────────────
   The adapter is deliberately tiny so tests can substitute one:
     create(id)                    – reset the row
     appendEvents(id, rows)        – rows: [{seq, event}]
     saveRun(state)                – status/text/usage/error/flags/artifacts
     read(id)                      – state, or null
     events(id, afterSeq)          – rows: [{seq, event}] newer than afterSeq
     abort(id)                     – set the cancelled flag
   Every call is best effort: a database hiccup must never break a live turn.
*/
let injectedStore = null;
export function setRunStore(adapter) {
  injectedStore = adapter || null;
}
const sharedStore = () => {
  if (injectedStore) return injectedStore;
  if (!accountsEnabled()) return null;
  sqlStore ??= makeSqlStore();
  return sqlStore;
};
let sqlStore = null;

function makeSqlStore() {
  const run = (text, params) =>
    dbQuery(text, params).then((result) => result.rows);
  return {
    // The conflict branch deliberately leaves `aborted` alone: a cancel that
    // another instance wrote must survive this instance creating or retrying
    // the row.
    create: (id) =>
      run(
        `INSERT INTO nexus_runs (id, status, text, seq, aborted, artifacts, awaiting)
         VALUES ($1, 'running', '', 0, false, '[]'::jsonb, NULL)
         ON CONFLICT (id) DO UPDATE SET status = 'running', text = '',
           usage = NULL, error = NULL, awaiting = NULL,
           artifacts = '[]'::jsonb, seq = 0, ended_at = NULL,
           updated_at = now(), created_at = now()`,
        [id],
      ),
    appendEvents: (id, rows) =>
      rows.length
        ? run(
            `INSERT INTO nexus_run_events (run_id, seq, body)
             SELECT $1, x.seq, x.body
               FROM jsonb_to_recordset($2::jsonb) AS x(seq integer, body jsonb)
             ON CONFLICT DO NOTHING`,
            [
              id,
              JSON.stringify(rows.map((r) => ({ seq: r.seq, body: r.event }))),
            ],
          )
        : Promise.resolve(),
    // aborted is OR-ed with the stored value: the instance streaming the turn
    // holds false locally and would otherwise clear a cancel set elsewhere.
    saveRun: (state) =>
      run(
        `UPDATE nexus_runs SET seq = $2, status = $3, text = $4,
           usage = $5::jsonb, error = $6,
           aborted = nexus_runs.aborted OR $7,
           awaiting = $8::jsonb,
           artifacts = $9::jsonb, ended_at = $10, updated_at = now()
         WHERE id = $1`,
        [
          state.id,
          state.seq,
          state.status,
          state.text,
          state.usage ? JSON.stringify(state.usage) : null,
          state.error,
          !!state.aborted,
          state.awaitingApproval
            ? JSON.stringify(state.awaitingApproval.payload)
            : null,
          JSON.stringify(state.artifacts || []),
          state.endedAt ? new Date(state.endedAt).toISOString() : null,
        ],
      ),
    read: async (id) => {
      const rows = await run(
        `SELECT id, status, text, usage, error, aborted, awaiting, artifacts,
                seq, created_at, ended_at
           FROM nexus_runs WHERE id = $1`,
        [id],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        status: row.status,
        text: row.text || "",
        usage: row.usage || null,
        error: row.error || null,
        aborted: !!row.aborted,
        awaitingApproval: row.awaiting ? { payload: row.awaiting } : null,
        artifacts: Array.isArray(row.artifacts) ? row.artifacts : [],
        seq: Number(row.seq) || 0,
        createdAt: row.created_at ? Date.parse(row.created_at) : Date.now(),
        endedAt: row.ended_at ? Date.parse(row.ended_at) : null,
      };
    },
    events: async (id, afterSeq) => {
      const rows = await run(
        `SELECT seq, body FROM nexus_run_events
          WHERE run_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3`,
        [id, Number(afterSeq) || 0, MAX_SHARED_EVENTS],
      );
      return rows.map((row) => ({ seq: Number(row.seq), event: row.body }));
    },
    abort: (id) =>
      run(`UPDATE nexus_runs SET aborted = true, updated_at = now() WHERE id = $1`, [
        id,
      ]),
    // Events first: they carry no lifetime of their own, so they must go with
    // the run they belong to or they would accumulate forever.
    prune: async (cutoffMs) => {
      const at = new Date(Number(cutoffMs) || Date.now()).toISOString();
      const events = await run(
        `DELETE FROM nexus_run_events WHERE run_id IN (
           SELECT id FROM nexus_runs
            WHERE COALESCE(ended_at, updated_at) < $1::timestamptz)
         RETURNING run_id`,
        [at],
      );
      const rows = await run(
        `DELETE FROM nexus_runs
          WHERE COALESCE(ended_at, updated_at) < $1::timestamptz
         RETURNING id`,
        [at],
      );
      return events.length + rows.length;
    },
  };
}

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
  persist(run);
  sweepShared();
  return run;
}

/* Expired runs must leave the database too, or every run ever streamed would
   sit in it for good. One sweep a minute is plenty; it rides on createRun so no
   timer is needed. */
let lastSharedSweep = 0;
const SWEEP_SHARED_MS = 60 * 1000;
function sweepShared(now = Date.now()) {
  const adapter = sharedStore();
  if (!adapter || typeof adapter.prune !== "function") return;
  if (now - lastSharedSweep < SWEEP_SHARED_MS) return;
  lastSharedSweep = now;
  Promise.resolve()
    .then(() => adapter.prune(now - RUN_TTL_MS))
    .catch(() => {});
}

/* One timer per run, at most one write every 250 ms: deltas arrive far faster
   than a database should be touched, and order only matters per run. */
const PERSIST_MS = 250;
function persist(run) {
  if (!sharedStore()) return;
  if (run.flushing) {
    run.flushAgain = true;
    return;
  }
  if (run.persistTimer) return;
  run.persistTimer = setTimeout(() => {
    run.persistTimer = null;
    flush(run).catch(() => {});
  }, PERSIST_MS);
  if (typeof run.persistTimer?.unref === "function") run.persistTimer.unref();
}

/* One flush per run at a time. Two overlapping passes could hand the same
   events to the store twice and, worse, land an older snapshot after a newer
   one — the row would then show less text than the run had produced. A pass
   that arrives while another is running just asks for one more pass at the
   end, which drains everything pushed in the meantime. */
async function flush(run) {
  if (run.flushing) {
    run.flushAgain = true;
    return;
  }
  const adapter = sharedStore();
  if (!adapter) return;
  run.flushing = true;
  try {
    await writeRun(run, adapter);
  } finally {
    run.flushing = false;
  }
  if (run.flushAgain) {
    run.flushAgain = false;
    await flush(run);
  }
}

async function writeRun(run, adapter) {
  const queued = run.pendingEvents || (run.pendingEvents = []);
  const batch = queued.slice(0);
  try {
    if (!run.persisted) {
      await adapter.create(run.id);
      run.persisted = true;
    }
    // A cancel may have been written by another instance; the instance that is
    // actually generating has to notice it, because only it can stop the turn.
    if (typeof adapter.read === "function") {
      const row = await adapter.read(run.id);
      if (row?.aborted && !run.aborted) {
        run.aborted = true;
        wake(run);
      }
    }
    if (batch.length) await adapter.appendEvents(run.id, batch);
    await adapter.saveRun(snapshotState(run));
    // only the rows this pass wrote leave the queue; anything pushed during the
    // await is still here for the next one
    queued.splice(0, batch.length);
  } catch {
    // A shared-store failure must not take the live turn down with it; the same
    // events are retried with a growing pause. `persisted` is only ever set
    // after a successful create, so a failed create retries on its own and a
    // failed write later does not re-create the row (which would clear it).
    run.persistTries = (run.persistTries || 0) + 1;
    if (run.persistTries <= 10 && !run.persistTimer) {
      const wait = Math.min(PERSIST_MS * 2 ** run.persistTries, 5000);
      run.persistTimer = setTimeout(() => {
        run.persistTimer = null;
        flush(run).catch(() => {});
      }, wait);
      if (typeof run.persistTimer?.unref === "function") run.persistTimer.unref();
    }
  }
}

function snapshotState(run) {
  return {
    id: run.id,
    status: run.status,
    text: run.text,
    usage: run.usage,
    error: run.error,
    aborted: run.aborted,
    awaitingApproval: run.awaitingApproval,
    artifacts: run.artifacts.map((a) => ({ ...a })),
    seq: run.seq,
    createdAt: run.createdAt,
    endedAt: run.endedAt,
  };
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
    const run = getRun(id) || (await loadRun(id));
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
  if (run) {
    run.aborted = true;
    wake(run);
  }
  // The turn may be streaming on another instance; the flag has to live where
  // that instance will look for it.
  const adapter = sharedStore();
  if (adapter) {
    Promise.resolve()
      .then(() => adapter.abort(id))
      .catch(() => {});
  }
  return !!run;
}
export async function abortRunShared(id) {
  if (abortRun(id)) return true;
  const run = await loadRun(id);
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
  const seq = run.seq + 1;
  applyEvent(run, seq, event);
  run.seq = seq;
  if (sharedStore()) {
    (run.pendingEvents ||= []).push({ seq, event });
    if (run.pendingEvents.length > MAX_EVENTS) run.pendingEvents.shift();
    persist(run);
  }
}

/* Applying an event is separated from assigning its sequence number so a run
   resynced from shared storage lands with the sequence it was written under. */
function applyEvent(run, seq, event, { text = true, artifacts = true } = {}) {
  if (!event || typeof event !== "object") return;
  if (text && typeof event.delta === "string") run.text += event.delta;
  if (!artifacts && event.artifact) return;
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

/* Artifacts arrive twice on purpose: once inside the row snapshot and once as
   an event. Whichever list is already here wins, and the difference is merged
   by sequence number so a file is never counted twice. */
function mergeArtifacts(run, incoming) {
  if (!Array.isArray(incoming) || !incoming.length) return;
  const seen = new Set(run.artifacts.map((a) => a.seq));
  let added = false;
  for (const artifact of incoming) {
    if (!artifact || seen.has(artifact.seq)) continue;
    run.artifacts.push({ ...artifact });
    seen.add(artifact.seq);
    added = true;
  }
  if (!added) return;
  run.artifacts.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  if (run.artifacts.length > MAX_ARTIFACTS)
    run.artifacts.splice(0, run.artifacts.length - MAX_ARTIFACTS);
}

/* ── reads across instances ─────────────────────────────────────────── */
const hydrate = (row) => ({
  id: row.id,
  status: row.status,
  text: row.text || "",
  usage: row.usage || null,
  error: row.error || null,
  seq: Number(row.seq) || 0,
  events: [],
  artifacts: Array.isArray(row.artifacts) ? row.artifacts : [],
  awaitingApproval: row.awaitingApproval
    ? { seq: Number(row.seq) || 0, payload: row.awaitingApproval.payload }
    : null,
  aborted: !!row.aborted,
  createdAt: row.createdAt || Date.now(),
  endedAt: row.endedAt || null,
  shared: true,
  waiters: new Set(),
});

/* A run created by another instance: read it from shared storage and keep it
   here so the rest of the endpoints can treat it like a local one. */
export async function loadRun(id) {
  if (typeof id !== "string" || !id) return undefined;
  const local = store.get(id);
  if (local) return local;
  const adapter = sharedStore();
  if (!adapter) return undefined;
  let row = null;
  try {
    row = await adapter.read(id);
  } catch {
    return undefined;
  }
  if (!row) return undefined;
  const run = hydrate(row);
  try {
    const rows = await adapter.events(id, 0);
    // The row already carries the text those deltas produced and the artifacts
    // those artifact events announced; replay only what is missing from it.
    for (const { seq, event } of rows)
      applyEvent(run, seq, event, { text: false, artifacts: false });
    mergeArtifacts(run, row.artifacts);
  } catch {
    // events are optional here; the snapshot above is already usable
  }
  store.set(id, run);
  return run;
}

/* Pull anything the owning instance has written since we last looked. */
async function resync(run) {
  const adapter = sharedStore();
  if (!adapter) return;
  try {
    const rows = await adapter.events(run.id, run.seq);
    for (const { seq, event } of rows) {
      // artifacts come from the row below, exactly once
      applyEvent(run, seq, event, { artifacts: false });
      if (seq > run.seq) run.seq = seq;
    }
    const row = await adapter.read(run.id);
    if (!row) return;
    mergeArtifacts(run, row.artifacts);
    if (row.text && row.text.length > run.text.length) run.text = row.text;
    if (row.status && row.status !== "running" && run.status === "running") {
      run.status = row.status;
      run.endedAt = row.endedAt || Date.now();
      if (row.error) run.error = row.error;
      if (row.usage) run.usage = row.usage;
      wake(run);
    }
    if (row.aborted && !run.aborted) {
      run.aborted = true;
      wake(run);
    }
  } catch {
    // stay with what we have; the next pass tries again
  }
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
  const shared = !!sharedStore();
  for (;;) {
    const fresh = run.events.filter((e) => e.seq > afterSeq);
    if (fresh.length || run.status !== "running") return fresh;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return fresh;
    if (shared) {
      // events written by the instance that owns the run are not in this
      // process's memory, so look there before going quiet
      await resync(run);
      const fromShared = run.events.filter((e) => e.seq > afterSeq);
      if (fromShared.length || run.status !== "running") return fromShared;
      const left = deadline - Date.now();
      if (left <= 0) return fromShared;
      await new Promise((resolve) => setTimeout(resolve, Math.min(400, left)));
      continue;
    }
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
