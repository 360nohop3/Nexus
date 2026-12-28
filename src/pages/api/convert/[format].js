import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { invalid, handle, limited, reject } from "../../../lib/http.mjs";
import { processDocument } from "../../../lib/processor.mjs";
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || await limited(req, res, "convert")) return;
  if (process.env.NEXUS_PROCESSOR === "0")
    return res
      .status(501)
      .json({ error: "All conversions disabled by NEXUS_PROCESSOR." });
  return handle(req, res, 4194304, async (data) => {
    if (req.headers["content-type"] !== "application/octet-stream")
      reject(415, "Expected binary upload.");
    const [type, result] = await processDocument(req.query.format, data);
    res.setHeader("Content-Type", type);
    res.setHeader("X-Nexus-Converter", "lightweight");
    res.setHeader("Content-Disposition", "attachment");
    res.end(result);
  });
}

export default withErrors(handler);
