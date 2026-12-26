// Per-user GitHub OAuth ("Connect GitHub") for Nexus.
//
// No account database in this phase: the connected visitor's GitHub
// access token lives in an encrypted, httpOnly cookie (AES-256-GCM).
// Chat/status/session/approve handlers read it into the request
// context (request-context.mjs), where connectors.mjs prefers it
// over the shared deployer GITHUB_TOKEN env fallback. The raw token
// never appears in page JavaScript or API responses.
//
// Setup (deployment owner, once): register a GitHub OAuth App at
// https://github.com/settings/developers with Authorization callback
// URL <deployment-origin>/api/connectors/github/callback, then set
// GITHUB_OAUTH_CLIENT_ID / GITHUB_OAUTH_CLIENT_SECRET server-side.
// NEXUS_SESSION_SECRET (recommended in production) keys cookie
// encryption and OAuth state signing; without it they derive from
// NEXUS_ACCESS_KEY, and in keyless local dev from an ephemeral
// per-process secret (cookies simply do not survive restarts there).
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { fail } from "./web.mjs";

export const GITHUB_TOKEN_COOKIE = "nexus-gh";
export const SESSION_COOKIE = "nexus-sid";
export const OAUTH_STATE_COOKIE = "nexus-gh-state";

const TOKEN_MAX_AGE = 60 * 60 * 24 * 365;
const STATE_MAX_AGE = 600;
const GITHUB_SCOPES = "repo read:user";

let ephemeralSecret = null;

// Fail-closed option (NEXUS_REQUIRE_SESSION_SECRET=1): cookie crypto
// refuses to derive key material from NEXUS_ACCESS_KEY. Set it once a
// dedicated NEXUS_SESSION_SECRET exists in the server env, so rotating
// the access key also invalidates outstanding GitHub cookies.
export const sessionSecretRequired = () =>
  (process.env.NEXUS_REQUIRE_SESSION_SECRET || "").trim() === "1";

export const sessionSecretReady = () =>
  !sessionSecretRequired() ||
  !!(process.env.NEXUS_SESSION_SECRET || "").trim();

const SESSION_SECRET_REQUIRED_ERROR =
  "NEXUS_SESSION_SECRET is required by this deployment (NEXUS_REQUIRE_SESSION_SECRET=1) but is not set on the server.";

function secretMaterial() {
  const dedicated = (process.env.NEXUS_SESSION_SECRET || "").trim();
  if (dedicated) return `nexus-session-v1:${dedicated}`;
  if (sessionSecretRequired()) throw new Error(SESSION_SECRET_REQUIRED_ERROR);
  const access = (process.env.NEXUS_ACCESS_KEY || "").trim();
  if (access) return `nexus-session-v1:access:${access}`;
  ephemeralSecret ??= randomBytes(32).toString("hex");
  return `nexus-session-v1:ephemeral:${ephemeralSecret}`;
}
const keyFor = (purpose) =>
  createHash("sha256").update(`${secretMaterial()}:${purpose}`).digest();

export const githubOAuthConfigured = () =>
  !!(process.env.GITHUB_OAUTH_CLIENT_ID || "").trim() &&
  !!(process.env.GITHUB_OAUTH_CLIENT_SECRET || "").trim();

// --- Encrypted cookie values ----------------------------------------------
const b64 = (buf) => Buffer.from(buf).toString("base64url");

export function encryptSecret(plaintext) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    keyFor("cookie-encryption"),
    iv,
  );
  const ct = Buffer.concat([
    cipher.update(String(plaintext), "utf8"),
    cipher.final(),
  ]);
  return ["v1", b64(iv), b64(cipher.getAuthTag()), b64(ct)].join(".");
}

export function decryptSecret(value) {
  try {
    const [version, iv, tag, ct] = String(value || "").split(".");
    if (version !== "v1" || !iv || !tag || !ct) return "";
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyFor("cookie-encryption"),
      Buffer.from(iv, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ct, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}

// --- Cookies ----------------------------------------------------------------
export function parseCookies(req) {
  const out = {};
  const header = req?.headers?.cookie || "";
  for (const part of String(header).split(";")) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim();
    if (!name || out[name] !== undefined) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      out[name] = decodeURIComponent(raw);
    } catch {
      out[name] = raw;
    }
  }
  return out;
}

export function isSecureRequest(req) {
  const proto = String(req?.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim();
  return (
    proto === "https" ||
    req?.socket?.encrypted === true ||
    process.env.VERCEL_ENV === "production"
  );
}

export function appendSetCookie(res, value) {
  const prev =
    typeof res.getHeader === "function" ? res.getHeader("Set-Cookie") : undefined;
  const list = prev ? (Array.isArray(prev) ? prev : [String(prev)]) : [];
  res.setHeader("Set-Cookie", [...list, value]);
}

function cookieValue(req, name, value, maxAge) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

export function setCookie(res, req, name, value, maxAge) {
  appendSetCookie(res, cookieValue(req, name, value, maxAge));
}

export function clearCookie(res, req, name) {
  appendSetCookie(res, cookieValue(req, name, "", 0));
}

export function getSessionId(req, res, { create = true } = {}) {
  const existing = parseCookies(req)[SESSION_COOKIE] || "";
  if (/^[0-9a-f]{32,64}$/.test(existing)) return existing;
  if (!create) return "";
  const sid = randomBytes(24).toString("hex");
  setCookie(res, req, SESSION_COOKIE, sid, TOKEN_MAX_AGE);
  return sid;
}

// --- OAuth state (CSRF + callback authentication) ----------------------------
function signState(payload) {
  return b64(
    createHmac("sha256", keyFor("oauth-state")).update(payload).digest(),
  );
}

// purpose distinguishes "connect GitHub as a connector" (default) from
// Phase 2 "sign in with GitHub" (accounts). Both flows share the one
// registered OAuth callback URL; the signed state carries the purpose.
export function createOAuthState(sid, purpose = "connect") {
  const payload = b64(
    Buffer.from(
      JSON.stringify({
        sid,
        purpose,
        exp: Date.now() + STATE_MAX_AGE * 1000,
        nonce: randomUUID(),
      }),
      "utf8",
    ),
  );
  return `${payload}.${signState(payload)}`;
}

export function readOAuthState(state, sid) {
  try {
    const raw = String(state || "");
    const dot = raw.lastIndexOf(".");
    if (dot < 1 || !sid) return null;
    const payload = raw.slice(0, dot);
    const given = Buffer.from(raw.slice(dot + 1));
    const expected = Buffer.from(signState(payload));
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (
      data?.sid !== sid ||
      !Number.isFinite(data?.exp) ||
      data.exp <= Date.now()
    )
      return null;
    return data;
  } catch {
    return null;
  }
}

export function verifyOAuthState(state, sid) {
  return readOAuthState(state, sid) !== null;
}

// --- GitHub OAuth endpoints ---------------------------------------------------
export function requestOrigin(req) {
  const proto =
    String(req?.headers?.["x-forwarded-proto"] || "")
      .split(",")[0]
      .trim()
      .toLowerCase() ||
    (req?.socket?.encrypted ? "https" : "http");
  // Normalize: GitHub compares redirect_uri exactly, so casing, a
  // default port, or a trailing dot would all read as a mismatch.
  let host = String(
    req?.headers?.["x-forwarded-host"] || req?.headers?.host || "localhost:3000",
  )
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (
    (proto === "https" && host.endsWith(":443")) ||
    (proto === "http" && host.endsWith(":80"))
  )
    host = host.slice(0, host.lastIndexOf(":"));
  if (host.endsWith(".")) host = host.slice(0, -1);
  return `${proto}://${host}`;
}

export const githubRedirectUri = (req) =>
  `${requestOrigin(req)}/api/connectors/github/callback`;

export function buildGithubAuthorizeUrl(req, state) {
  const params = new URLSearchParams({
    client_id: (process.env.GITHUB_OAUTH_CLIENT_ID || "").trim(),
    redirect_uri: githubRedirectUri(req),
    scope: GITHUB_SCOPES,
    state,
  });
  return `https://github.com/login/oauth/authorize?${params}`;
}

export async function exchangeGithubCode(req, code) {
  let res;
  try {
    res = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: (process.env.GITHUB_OAUTH_CLIENT_ID || "").trim(),
        client_secret: (process.env.GITHUB_OAUTH_CLIENT_SECRET || "").trim(),
        code,
        redirect_uri: githubRedirectUri(req),
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    fail("Could not reach GitHub to finish connecting. Retry.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token)
    fail(
      `GitHub did not return an access token (HTTP ${res.status}). Retry connecting.`,
    );
  return body.access_token;
}

// --- Per-request user token ---------------------------------------------------
export function requestGithubTokenFromRequest(req) {
  return decryptSecret(parseCookies(req)[GITHUB_TOKEN_COOKIE] || "");
}

export function setGithubTokenCookie(res, req, token) {
  setCookie(
    res,
    req,
    GITHUB_TOKEN_COOKIE,
    encryptSecret(token),
    TOKEN_MAX_AGE,
  );
}
