import { withErrors } from "../../../lib/errors.mjs";
import Ajv from "ajv";
import { allowed } from "../../../lib/access.mjs";
import { invalid, handle, reject, json } from "../../../lib/http.mjs";
const ids =
  "python n8n supabase pandas plotly whisper mcp tesseract-ocr unstructured pdf-toolkit sql-playground data-cleaner json-studio regex-lab api-tester image-studio qr-barcode dev-utilities text-toolkit math-units web-reader-search speech-dictation pipelines diagnostics".split(
    " ",
  );
const validate = new Ajv().compile({
  type: "object",
  additionalProperties: false,
  required: ["id", "ms", "failed"],
  properties: {
    id: { type: "string", maxLength: 64, enum: ids },
    ms: { type: "integer", minimum: 0, maximum: 3600000 },
    failed: { type: "boolean" },
  },
});
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res)) return;
  return handle(req, res, 1024, (data) => {
    if (process.env.NEXUS_METRICS !== "1") reject(403, "Metrics disabled.");
    const event = json(data);
    if (
      req.headers["content-type"]?.split(";")[0] !== "application/json" ||
      !validate(event)
    )
      reject(400, "Invalid metric.");
    console.info(JSON.stringify(event));
    res.status(204).end();
  });
}

export default withErrors(handler);
