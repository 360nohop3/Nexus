import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { handle, invalid, limited, reject } from "../../../lib/http.mjs";
import { clearCookie } from "../../../lib/github-oauth.mjs";
import {
  accountsEnabled,
  deleteUser,
  userFromRequest,
  USER_SESSION_COOKIE,
} from "../../../lib/accounts.mjs";

// Delete the signed-in account and everything attached to it
// (sessions, vault tokens, auto-approve prefs, saved workspace)
// via ON DELETE CASCADE. The separate GitHub connector cookie is
// untouched — Disconnect GitHub handles that.
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || await limited(req, res, "auth-delete")) return;
  return handle(req, res, 4096, async () => {
    if (!accountsEnabled())
      reject(
        503,
        "Accounts are not enabled on this deployment yet (set DATABASE_URL).",
      );
    const user = await userFromRequest(req);
    if (!user) reject(401, "Sign in with GitHub first.");
    await deleteUser(user.id);
    clearCookie(res, req, USER_SESSION_COOKIE);
    res.json({ ok: true });
  });
}

export default withErrors(handler);
