import {
  clearCookie,
  exchangeGithubCode,
  getSessionId,
  OAUTH_STATE_COOKIE,
  parseCookies,
  sessionSecretReady,
  setGithubTokenCookie,
  verifyOAuthState,
} from "../../../../lib/github-oauth.mjs";

// GitHub redirects here after the user authorizes Nexus. The browser
// sends no Authorization header on this redirect, so authentication
// is the signed, session-bound state cookie set by the connect step
// (unguessable, 10-minute expiry) plus a matching state parameter.
// On success the user's GitHub token is stored only in an encrypted
// httpOnly cookie; failures bounce back to the app with ?github=error.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const bounce = (result) => res.redirect(302, `/?github=${result}`);
  try {
    if (!sessionSecretReady()) return bounce("error");
    const sid = getSessionId(req, res, { create: false });
    const state = String(req.query?.state || "");
    const cookieState = parseCookies(req)[OAUTH_STATE_COOKIE] || "";
    if (
      !sid ||
      !state ||
      state !== cookieState ||
      !verifyOAuthState(state, sid) ||
      typeof req.query?.code !== "string" ||
      !req.query.code
    )
      return bounce("error");
    const token = await exchangeGithubCode(req, req.query.code);
    setGithubTokenCookie(res, req, token);
    clearCookie(res, req, OAUTH_STATE_COOKIE);
    return bounce("connected");
  } catch {
    return bounce("error");
  }
}
