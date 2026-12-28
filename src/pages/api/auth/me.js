import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { githubOAuthConfigured } from "../../../lib/github-oauth.mjs";
import { googleConfigured, googleRedirectUri } from "../../../lib/google-oauth.mjs";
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
  // Which sign-in buttons can exist is a server fact, not a guess: the panel
  // hides a provider that is not configured instead of offering a dead button.
  const signIn = {
    github: githubOAuthConfigured(),
    google: googleConfigured(),
    // The absolute URI Google has to be told, built exactly the way the
    // connect route builds it, so the panel can never show a near-miss.
    redirectUri: googleRedirectUri(req),
  };
  if (!accountsEnabled())
    return res.status(200).json({ enabled: false, user: null, signIn });
  try {
    const user = await userFromRequest(req);
    if (!user) return res.status(200).json({ enabled: true, user: null, signIn });
    const [autoApprove, vault] = await Promise.all([
      getAutoApprove(user.id),
      listUserTokenConnectors(user.id),
    ]);
    return res.status(200).json({ enabled: true, user, autoApprove, vault, signIn });
  } catch {
    return res.status(200).json({ enabled: true, user: null, signIn });
  }
}

export default withErrors(handler);
