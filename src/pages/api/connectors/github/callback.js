import { withErrors } from "../../../../lib/errors.mjs";
import {
  clearCookie,
  exchangeGithubCode,
  getSessionId,
  OAUTH_STATE_COOKIE,
  parseCookies,
  readOAuthState,
  sessionSecretReady,
  setCookie,
  setGithubTokenCookie,
} from "../../../../lib/github-oauth.mjs";
import {
  accountsEnabled,
  createDbSession,
  fetchGithubProfile,
  upsertGithubUser,
  USER_SESSION_COOKIE,
  USER_SESSION_MAX_AGE,
} from "../../../../lib/accounts.mjs";

// GitHub redirects here after the user authorizes Nexus. The browser
// sends no Authorization header on this redirect, so authentication
// is the signed, session-bound state cookie set by the connect step
// (unguessable, 10-minute expiry) plus a matching state parameter.
//
// One callback serves both flows (a GitHub OAuth App registers a
// single callback URL): the signed state carries the purpose.
// "connect" (default) stores the visitor's token in the encrypted
// nexus-gh cookie, as before. "login" (Phase 2 sign-in) additionally
// upserts the account row and sets the nexus-user session cookie —
// and connects GitHub too, since the same grant covers both.
async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const bounce = (result) => res.redirect(302, `/?github=${result}`);
  try {
    if (!sessionSecretReady()) return bounce("error");
    const sid = getSessionId(req, res, { create: false });
    const state = String(req.query?.state || "");
    const cookieState = parseCookies(req)[OAUTH_STATE_COOKIE] || "";
    const stateData =
      sid && state && state === cookieState
        ? readOAuthState(state, sid)
        : null;
    if (
      !stateData ||
      typeof req.query?.code !== "string" ||
      !req.query.code
    )
      return bounce("error");
    const token = await exchangeGithubCode(req, req.query.code);
    if (stateData.purpose === "login") {
      if (!accountsEnabled())
        return res.redirect(302, "/?signedin=error");
      const profile = await fetchGithubProfile(token);
      if (!profile) return res.redirect(302, "/?signedin=error");
      const user = await upsertGithubUser(profile);
      const rawSession = await createDbSession(user.id);
      setCookie(res, req, USER_SESSION_COOKIE, rawSession, USER_SESSION_MAX_AGE);
      setGithubTokenCookie(res, req, token);
      clearCookie(res, req, OAUTH_STATE_COOKIE);
      return res.redirect(302, "/?signedin=1");
    }
    setGithubTokenCookie(res, req, token);
    clearCookie(res, req, OAUTH_STATE_COOKIE);
    return bounce("connected");
  } catch {
    return bounce("error");
  }
}

export default withErrors(handler);
