import { allowed } from "../../../../lib/access.mjs";
import { invalid, handle } from "../../../../lib/http.mjs";
import {
  getRun,
  runLabel,
  nextRunEvents,
} from "../../../../lib/runs.mjs";
export const config = { api: { bodyParser: false }, maxDuration: 60 };
// Unknown/expired runs keep the stub this route always answered with:
// the shell treats it as a terminal Failed event and stops retrying.
const NOT_FOUND =
  'retry: 15000\n\ndata: {"status":"Failed","text":"Run not found. Retry this task."}\n\n';
export default async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res, "GET")) return;
  return handle(req, res, 0, () => streamRun(req, res));
}
async function streamRun(req, res) {
  const id = typeof req.query?.id === "string" ? req.query.id : "";
  const run = getRun(id);
  if (!run) {
    if (req.aborted || res.destroyed) return;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.end(NOT_FOUND);
    return;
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
  const deadline = Date.now() + 50000; // shell reconnects and re-snapshots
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
