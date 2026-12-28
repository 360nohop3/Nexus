import { withErrors } from "../../../../lib/errors.mjs";
import { allowed } from "../../../../lib/access.mjs";
import { handle, invalid, limited, reject } from "../../../../lib/http.mjs";
import {
  getSessionId,
  sessionSecretReady,
  setCookie,
} from "../../../../lib/github-oauth.mjs";
import {
  buildGoogleAuthorizeUrl,
  createGoogleState,
  GOOGLE_PKCE_COOKIE,
  GOOGLE_STATE_COOKIE,
  googleConfigured,
  googleRedirectUri,
  pkcePair,
} from "../../../../lib/google-oauth.mjs";
import { accountsEnabled } from "../../../../lib/accounts.mjs";

// Start "Continue with Google". Same shape as the GitHub sign-in route: the
// browser gets a short-lived, signed state cookie plus a PKCE verifier, and the
// callback checks both before any account is touched. Each missing prerequisite
// is refused by name so the owner knows exactly which variable to set.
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
        "Google sign-in is unavailable: this deployment requires NEXUS_SESSION_SECRET on the server but it is not set yet.",
      );
    if (!googleConfigured())
      reject(
        503,
        "Google sign-in is not configured on this deployment yet. The owner enables it with GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, and registers the redirect URI from the Connect panel in Google Cloud.",
      );
    const sid = getSessionId(req, res);
    const state = createGoogleState(sid);
    const { verifier, challenge } = pkcePair();
    setCookie(res, req, GOOGLE_STATE_COOKIE, state, 600);
    setCookie(res, req, GOOGLE_PKCE_COOKIE, verifier, 600);
    // the redirect URI is returned so the panel can show exactly what to
    // register in Google Cloud — a mismatch there is the usual failure
    res.json({
      url: buildGoogleAuthorizeUrl(req, state, challenge),
      redirectUri: googleRedirectUri(req),
    });
  });
}

export default withErrors(handler);
