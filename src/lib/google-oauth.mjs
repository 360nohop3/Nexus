// Google sign-in (OpenID Connect + PKCE), dormant until the owner sets keys.
//
// Modelled on github-oauth.mjs so there is one mental model: a signed state
// cookie bound to this browser, a 10-minute window, and a redirect back to a
// single callback route. Google is a plain OIDC provider, so this flow is
// smaller than GitHub's: no connector grant rides along, and the profile comes
// from the userinfo endpoint. Accounts themselves live in accounts.mjs; this
// module only speaks HTTP to Google and never touches the database.
import { createHash, randomBytes } from "node:crypto";
import {
  createOAuthState,
  readOAuthState,
  requestOrigin,
} from "./github-oauth.mjs";

export const GOOGLE_STATE_COOKIE = "nexus-g-state";
export const GOOGLE_PKCE_COOKIE = "nexus-g-pkce";

const SCOPES = "openid email profile";

export const googleConfigured = () =>
  !!(process.env.GOOGLE_CLIENT_ID || "").trim() &&
  !!(process.env.GOOGLE_CLIENT_SECRET || "").trim();

// Google compares redirect_uri byte for byte, so it is built from the same
// origin helper GitHub uses (forwarded proto/host, no default port, no dot).
export const googleRedirectUri = (req) =>
  `${requestOrigin(req)}/api/auth/google/callback`;

const b64url = (buffer) =>
  Buffer.from(buffer).toString("base64url");

// PKCE: the browser holds the verifier, Google holds only its SHA-256. An
// intercepted authorization code is then useless without the same browser.
export function pkcePair() {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

export const createGoogleState = (sid) => createOAuthState(sid, "google");
export const readGoogleState = (state, sid) => readOAuthState(state, sid);

export function buildGoogleAuthorizeUrl(req, state, challenge) {
  const params = new URLSearchParams({
    client_id: (process.env.GOOGLE_CLIENT_ID || "").trim(),
    redirect_uri: googleRedirectUri(req),
    response_type: "code",
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    access_type: "online",
    prompt: "select_account",
    include_granted_scopes: "true",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export async function exchangeGoogleCode(req, code, verifier) {
  let res;
  try {
    res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        client_id: (process.env.GOOGLE_CLIENT_ID || "").trim(),
        client_secret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
        code: String(code || ""),
        code_verifier: String(verifier || ""),
        grant_type: "authorization_code",
        redirect_uri: googleRedirectUri(req),
      }).toString(),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return null;
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token) return null;
  return { accessToken: body.access_token, idToken: body.id_token || null, scope: body.scope || "" };
}

export async function fetchGoogleProfile(accessToken) {
  let res;
  try {
    res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  if (!body?.sub) return null;
  return {
    googleId: String(body.sub),
    email: String(body.email || "").toLowerCase(),
    emailVerified: body.email_verified === true,
    name: body.name || null,
    avatarUrl: body.picture || null,
  };
}
