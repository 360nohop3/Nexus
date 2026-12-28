import { withErrors } from "../../../../lib/errors.mjs";
import { allowed } from "../../../../lib/access.mjs";
import { handle, invalid, limited, reject } from "../../../../lib/http.mjs";
import {
  buildGithubAuthorizeUrl,
  createOAuthState,
  getSessionId,
  githubOAuthConfigured,
  sessionSecretReady,
  OAUTH_STATE_COOKIE,
  setCookie,
} from "../../../../lib/github-oauth.mjs";
import { accountsEnabled } from "../../../../lib/accounts.mjs";

// Start Phase 2 GitHub sign-in. Returns the github.com authorize URL
// with a purpose=login state; the shared OAuth callback
// (/api/connectors/github/callback) branches on that purpose — this
// app only has the one callback URL registered, and GitHub's grant
// doubles as the connector connection.
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || await limited(req, res, "auth-connect")) return;
  return handle(req, res, 4096, async () => {
    if (!accountsEnabled())
      reject(
        503,
        "Accounts are not enabled on this deployment yet. The owner enables them by setting DATABASE_URL on the server.",
      );
    if (!sessionSecretReady())
      reject(
        503,
        "GitHub sign-in is unavailable: this deployment requires NEXUS_SESSION_SECRET on the server but it is not set yet.",
      );
    if (!githubOAuthConfigured())
      reject(
        503,
        "GitHub sign-in is not configured on this deployment yet. The owner enables it with GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET.",
      );
    const sid = getSessionId(req, res);
    const state = createOAuthState(sid, "login");
    setCookie(res, req, OAUTH_STATE_COOKIE, state, 600);
    res.json({ url: buildGithubAuthorizeUrl(req, state) });
  });
}

export default withErrors(handler);
