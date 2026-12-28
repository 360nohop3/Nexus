import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { forward } from "../../../lib/proxy.mjs";
import { limited } from "../../../lib/http.mjs";
export const config = { api: { bodyParser: false, responseLimit: "10mb" } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (await limited(req, res, "tools-web")) return;
  return forward(req, res, true);
}

export default withErrors(handler);
