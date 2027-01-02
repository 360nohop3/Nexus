import { withErrors } from "../../../../lib/errors.mjs";
import { allowed } from "../../../../lib/access.mjs";
import { invalid, handle } from "../../../../lib/http.mjs";
import {
  loadRun,
  runLabel,
  nextRunEvents,
  waitForRun,
} from "../../../../lib/runs.mjs";
export const config = { api: { bodyParser: false }, maxDuration: 60 };
// Unknown runs are NOT terminal: the shell subscribes before the chat
// POST has created the run (big tasks prepare attachments first), and
// the run may also live on another warm instance, reachable through the
// shared run store. Wait briefly for the run to appear, then answer a plain
// 404 so the shell falls back to snapshot polling with its own grace window
// instead of locking the run into a bogus Failed state.
const runWaitMs = () => {
  const parsed = Number(process.env.NEXUS_RUN_WAIT_MS);
  return Number.isFinite(parsed)
    ? Math.min(30000, Math.max(0, parsed))
    : 15000;
};
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res, "GET")) return;
  return handle(req, res, 0, () => streamRun(req, res));
}
async function streamRun(req, res) {
  const startedAt = Date.now();
  const id = typeof req.query?.id === "string" ? req.query.id : "";
  let run = await loadRun(id);
  if (!run)
    run = await waitForRun(id, {
      timeoutMs: runWaitMs(),
      shouldContinue: () => !req.aborted && !res.destroyed,
    });
  if (!run) {
    if (req.aborted || res.destroyed) return;
    return res.status(404).json({ error: "Run not found" });
  }
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Connection", "keep-alive");
  if (typeof res.flushHeaders === "function") res.flushHeaders();
  let closed = false;
  res.on?.("close", () => {
    closed = true;
  });
  const send = (obj) => {
    if (!closed && !res.destroyed)
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };
  // Snapshot first: the shell accumulates delta events onto the last
  // text it saw, so joining mid-run starts from the buffered text.
  send({
    status: runLabel(run),
    text: run.text,
    ...(run.usage ? { usage: run.usage } : {}),
  });
  let afterSeq = run.seq;
  const deadline = startedAt + 50000; // shell reconnects and re-snapshots
  while (
    !closed &&
    !res.destroyed &&
    run.status === "running" &&
    Date.now() < deadline
  ) {
    const fresh = await nextRunEvents(run, afterSeq);
    if (!fresh.length) {
      if (!closed && !res.destroyed) res.write(": ping\n\n");
      continue;
    }
    for (const { seq, event } of fresh) {
      afterSeq = seq;
      const out = { ...event };
      delete out.artifact;
      if (event.done) {
        out.status = "Completed";
        out.text = run.text;
      } else if (event.error) out.status = "Failed";
      send(out);
    }
  }
  if (!closed && !res.destroyed) res.end();
}

export default withErrors(handler);
