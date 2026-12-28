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

// Start GitHub OAuth for this browser session. Returns the github.com
// authorize URL; the browser navigates there directly. The signed
// state cookie binds the callback to this session (the callback
// redirect itself carries no Authorization header).
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || await limited(req, res, "github-connect")) return;
  return handle(req, res, 4096, async () => {
    if (!sessionSecretReady())
      reject(
        503,
        "GitHub connect is unavailable: this deployment requires NEXUS_SESSION_SECRET on the server but it is not set yet.",
      );
    if (!githubOAuthConfigured())
      reject(
        503,
        "GitHub connect is not configured on this deployment yet. The owner enables it with GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET.",
      );
    const sid = getSessionId(req, res);
    const state = createOAuthState(sid);
    setCookie(res, req, OAUTH_STATE_COOKIE, state, 600);
    res.json({ url: buildGithubAuthorizeUrl(req, state) });
  });
}

export default withErrors(handler);
