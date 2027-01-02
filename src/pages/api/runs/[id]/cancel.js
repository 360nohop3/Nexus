import { withErrors } from "../../../../lib/errors.mjs";
import { allowed } from "../../../../lib/access.mjs";
import { invalid } from "../../../../lib/http.mjs";
import { abortRunShared } from "../../../../lib/runs.mjs";
export const config = { api: { bodyParser: false } };
// POST /api/runs/<id>/cancel — the shell calls this (via xr) when the
// user stops a remote run; our own stop path posts here too. Sets the
// aborted flag; the turn unwinds at its next emit and the run ends as
// Failed with the text produced so far. Unknown ids are a no-op 200. The
// flag is also written to the shared run store, because the turn may be
// streaming on an instance other than this one.
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res, "POST")) return;
  const id = typeof req.query?.id === "string" ? req.query.id : "";
  await abortRunShared(id);
  return res.status(200).json({ ok: true });
}

export default withErrors(handler);
