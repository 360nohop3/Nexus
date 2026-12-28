import { withErrors } from "../../../../lib/errors.mjs";
import {
  clearCookie,
  getSessionId,
  parseCookies,
  setCookie,
} from "../../../../lib/github-oauth.mjs";
import {
  exchangeGoogleCode,
  fetchGoogleProfile,
  GOOGLE_PKCE_COOKIE,
  GOOGLE_STATE_COOKIE,
  googleConfigured,
  readGoogleState,
} from "../../../../lib/google-oauth.mjs";
import {
  accountsEnabled,
  createDbSession,
  upsertGoogleUser,
  USER_SESSION_COOKIE,
  USER_SESSION_MAX_AGE,
} from "../../../../lib/accounts.mjs";

// Google redirects here. The browser sends no Authorization header, so the
// proof of who started this flow is the signed state cookie (bound to this
// browser's session id, 10 minutes) plus the PKCE verifier from the same
// browser — never the query string alone.
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const bounce = (result, reason) =>
    res.redirect(
      302,
      `/?google=${result}${reason ? `&reason=${encodeURIComponent(String(reason).slice(0, 160))}` : ""}`,
    );
  try {
    if (!accountsEnabled() || !googleConfigured()) return bounce("error", "Sign-in is not configured on this deployment.");
    const sid = getSessionId(req, res, { create: false });
    const state = String(req.query?.state || "");
    const cookies = parseCookies(req);
    const stateData = readGoogleState(state, sid);
    const verifier = cookies[GOOGLE_PKCE_COOKIE] || "";
    clearCookie(res, req, GOOGLE_STATE_COOKIE);
    clearCookie(res, req, GOOGLE_PKCE_COOKIE);
    if (!stateData || stateData.purpose !== "google" || cookies[GOOGLE_STATE_COOKIE] !== state || !verifier)
      return bounce("error", "That sign-in link expired or came from another browser. Try again.");

    if (req.query?.error) return bounce("denied", String(req.query.error));
    const code = String(req.query?.code || "");
    if (!code) return bounce("error", "Google did not return a code.");

    const token = await exchangeGoogleCode(req, code, verifier);
    if (!token) return bounce("error", "Google refused the code exchange.");
    const profile = await fetchGoogleProfile(token.accessToken);
    if (!profile) return bounce("error", "Could not read the Google profile.");

    const { user, error } = await upsertGoogleUser(profile);
    if (error || !user) return bounce("error", error || "Could not create the account.");
    const session = await createDbSession(user.id);
    setCookie(res, req, USER_SESSION_COOKIE, session, USER_SESSION_MAX_AGE);
    return bounce("signedin");
  } catch {
    return bounce("error", "Sign-in failed unexpectedly.");
  }
}

export default withErrors(handler);
