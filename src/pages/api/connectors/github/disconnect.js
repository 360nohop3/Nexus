import { withErrors } from "../../../../lib/errors.mjs";
import { allowed } from "../../../../lib/access.mjs";
import { handle, invalid, limited } from "../../../../lib/http.mjs";
import {
  clearCookie,
  GITHUB_TOKEN_COOKIE,
} from "../../../../lib/github-oauth.mjs";

// Forget this browser's connected GitHub account. The shared server
// GITHUB_TOKEN fallback (if the deployment sets one) is unaffected.
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || await limited(req, res, "github-disconnect")) return;
  return handle(req, res, 4096, async () => {
    clearCookie(res, req, GITHUB_TOKEN_COOKIE);
    res.json({ disconnected: true });
  });
}

export default withErrors(handler);
