import { withErrors } from "../../../lib/errors.mjs";
import { invalid, limited } from "../../../lib/http.mjs";
import { allowed } from "../../../lib/access.mjs";
import { poll } from "../../../lib/media.mjs";
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res, "GET")) return;
  if (await limited(req, res, "media")) return;
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" || !process.env.FAL_KEY)
    return res.status(404).json({ error: "Media provider unavailable." });
  try {
    res.json(await poll(req.query.kind, req.query.id));
  } catch (e) {
    res.status(422).json({
      error: e.safe
        ? e.message
        : "Cannot retrieve media. Check the job or provider.",
    });
  }
}

export default withErrors(handler);
