import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import {
  accountsEnabled,
  getAutoApprove,
  listUserTokenConnectors,
  userFromRequest,
} from "../../../lib/accounts.mjs";

// Who is signed in on this browser, plus their server-side state.
// Dormant shape ({enabled:false}) until DATABASE_URL is configured,
// so the panel simply hides the account box. DB hiccups degrade to
// signed-out instead of breaking the panel.
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET")
    return res.status(405).json({ error: "Method not allowed" });
  if (!accountsEnabled())
    return res.status(200).json({ enabled: false, user: null });
  try {
    const user = await userFromRequest(req);
    if (!user) return res.status(200).json({ enabled: true, user: null });
    const [autoApprove, vault] = await Promise.all([
      getAutoApprove(user.id),
      listUserTokenConnectors(user.id),
    ]);
    return res.status(200).json({ enabled: true, user, autoApprove, vault });
  } catch {
    return res.status(200).json({ enabled: true, user: null });
  }
}

export default withErrors(handler);
