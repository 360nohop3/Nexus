import { withErrors } from "../../../lib/errors.mjs";
import { invalid } from "../../../lib/http.mjs";
import { limited } from "../../../lib/http.mjs";
import { allowed } from "../../../lib/access.mjs";
import { extract, retrieve } from "../../../lib/files.mjs";
export const config = { api: { bodyParser: false } };
async function upload(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res)) return;
  if (await limited(req, res, "upload")) return;
  res.setHeader("Cache-Control", "no-store");
  if (
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/octet-stream" ||
    !req.headers["x-name"]
  )
    return res.status(400).json({ error: "Send a named file." });
  try {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 5000000)
        return res.status(413).json({ error: "Maximum upload size: 5 MB" });
      chunks.push(c);
    }
    const text = await extract(
      {
        buffer: Buffer.concat(chunks),
        name: decodeURIComponent(req.headers["x-name"]),
      },
      decodeURIComponent(req.headers["x-question"] || ""),
    );
    res.json({
      text:
        text.length > 12000
          ? await retrieve(
              text,
              decodeURIComponent(req.headers["x-question"] || ""),
            )
          : text,
    });
  } catch (e) {
    res.status(422).json({
      error: e.safe
        ? e.message
        : "Cannot read this file. Check its format and provider configuration.",
    });
  }
}

export default withErrors(upload);
