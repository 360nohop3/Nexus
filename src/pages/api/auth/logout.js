import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { handle, invalid } from "../../../lib/http.mjs";
import { clearCookie } from "../../../lib/github-oauth.mjs";
import {
  accountsEnabled,
  deleteDbSession,
  sessionTokenFromRequest,
  USER_SESSION_COOKIE,
} from "../../../lib/accounts.mjs";

// Sign out of the Phase 2 account session (the GitHub connector
// cookie is separate — use Disconnect GitHub for that).
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res)) return;
  return handle(req, res, 4096, async () => {
    if (accountsEnabled()) {
      try {
        await deleteDbSession(sessionTokenFromRequest(req));
      } catch {
        /* cookie is cleared either way */
      }
    }
    clearCookie(res, req, USER_SESSION_COOKIE);
    res.json({ ok: true });
  });
}

export default withErrors(handler);
