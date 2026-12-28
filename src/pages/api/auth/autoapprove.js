import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { handle, invalid, json, limited, reject } from "../../../lib/http.mjs";
import {
  accountsEnabled,
  AUTOAPPROVE_CONNECTORS,
  getAutoApprove,
  setAutoApprovePref,
  userFromRequest,
} from "../../../lib/accounts.mjs";

// Server-side per-user auto-approve preference (Phase 2). The panel
// toggle writes here when signed in (and keeps the browser-local
// copy as fallback); the approval card honors the server value.
// Neon is rejected outright: SQL always asks.
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || await limited(req, res, "auth-autoapprove")) return;
  return handle(req, res, 4096, async (data) => {
    if (!accountsEnabled())
      reject(
        503,
        "Accounts are not enabled on this deployment yet (set DATABASE_URL).",
      );
    const user = await userFromRequest(req);
    if (!user) reject(401, "Sign in with GitHub first.");
    const body = json(data) || {};
    if (!AUTOAPPROVE_CONNECTORS.has(body.connector))
      reject(400, `Unknown connector: ${body.connector || "(missing)"}`);
    if (typeof body.enabled !== "boolean")
      reject(400, "Provide {connector, enabled: boolean}.");
    await setAutoApprovePref(user.id, body.connector, body.enabled);
    res.json({ ok: true, autoApprove: await getAutoApprove(user.id) });
  });
}

export default withErrors(handler);
