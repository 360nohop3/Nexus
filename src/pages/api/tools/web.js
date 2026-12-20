import { allowed } from "../../../lib/access.mjs";
import { forward } from "../../../lib/proxy.mjs";
export const config = { api: { bodyParser: false, responseLimit: "10mb" } };
export default async function handler(req, res) {
  if (!allowed(req, res)) return;
  return forward(req, res, true);
}
