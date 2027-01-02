import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { invalid } from "../../../lib/http.mjs";
import { loadRun, runSnapshot } from "../../../lib/runs.mjs";
export const config = { api: { bodyParser: false } };
// Cheap reads behind the access gate — memory first, then the shared run
// store, so a poll that lands on a different instance still finds the run.
// Intentionally not rate-limited like chat: the shell polls this while its
// SSE stream is unavailable, and the client resume poller every couple of
// seconds. The shell matches on the exact "Run not found" message.
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res, "GET")) return;
  const id = typeof req.query?.id === "string" ? req.query.id : "";
  const run = await loadRun(id);
  if (!run) return res.status(404).json({ error: "Run not found" });
  return res.status(200).json(runSnapshot(run));
}

export default withErrors(handler);
