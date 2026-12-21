import { allowed } from "../../../../lib/access.mjs";
import { invalid, handle } from "../../../../lib/http.mjs";
export const config = { api: { bodyParser: false } };
export default async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res, "GET")) return;
  return handle(req, res, 0, () => {
    if (req.aborted || res.destroyed) return;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.end(
      'retry: 15000\n\ndata: {"status":"Failed","text":"Run not found. Retry this task."}\n\n',
    );
  });
}
