import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { handle, invalid, json, limited, reject } from "../../../lib/http.mjs";
import {
  accountsEnabled,
  deleteUserToken,
  listUserTokenConnectors,
  saveUserToken,
  userFromRequest,
  validateVaultFields,
  VAULT_CONNECTORS,
} from "../../../lib/accounts.mjs";

// Per-user connector token vault (Phase 2).
// POST   {connector, fields}  save (replace) this user's credentials
// DELETE {connector}          remove them
// Stored encrypted at rest; never returned by any endpoint — the
// panel learns only which connectors have a saved token (via /me).
export const config = { api: { bodyParser: false } };
async function requireUser(req, res) {
  if (!accountsEnabled())
    reject(
      503,
      "Accounts are not enabled on this deployment yet (set DATABASE_URL).",
    );
  const user = await userFromRequest(req);
  if (!user) reject(401, "Sign in with GitHub first.");
  return user;
}
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (!["POST", "DELETE"].includes(req.method))
    return res.status(405).json({ error: "Method not allowed" });
  if (invalid(req, res, req.method) || await limited(req, res, "auth-tokens"))
    return;
  return handle(req, res, 16384, async (data) => {
    const user = await requireUser(req, res);
    const body = json(data) || {};
    if (!VAULT_CONNECTORS.has(body.connector))
      reject(400, `Unknown connector: ${body.connector || "(missing)"}`);
    if (req.method === "DELETE") {
      await deleteUserToken(user.id, body.connector);
      return res.json({
        ok: true,
        vault: await listUserTokenConnectors(user.id),
      });
    }
    const checked = validateVaultFields(body.connector, body.fields);
    if (checked.error) reject(400, checked.error);
    await saveUserToken(user.id, body.connector, checked.fields);
    res.json({ ok: true, vault: await listUserTokenConnectors(user.id) });
  });
}

export default withErrors(handler);
