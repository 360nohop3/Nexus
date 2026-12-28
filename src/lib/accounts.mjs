// Phase 2 accounts: GitHub sign-in sessions, the per-user encrypted
// connector-token vault, and server-side auto-approve preferences.
//
// Everything here is dormant until a database URL is configured
// (db.mjs). Vault values are encrypted with the same AES-256-GCM
// helpers as the GitHub cookie (github-oauth.mjs) and are only ever
// decrypted server-side, per request, for the signed-in owner — no
// API returns a stored credential. Session cookies carry a random
// opaque token; only its SHA-256 hash is stored.
import { createHash, randomBytes } from "node:crypto";
import { accountsEnabled, dbQuery } from "./db.mjs";
import { decryptSecret, encryptSecret, parseCookies } from "./github-oauth.mjs";
import { ALLOWED_IDS } from "./request-tokens.mjs";

export { accountsEnabled };

export const USER_SESSION_COOKIE = "nexus-user";
export const USER_SESSION_MAX_AGE = 60 * 60 * 24 * 90; // 90 days

// Connectors whose credentials can live in the vault. GitHub excluded:
// its credential is the OAuth login/connection itself.
export const VAULT_CONNECTORS = new Set([
  "vercel",
  "netlify",
  "gitlab",
  "supabase",
  "neon",
  "cloudflare",
  "sentry",
  "render",
  "huggingface",
]);

// Auto-approve preferences can be stored per user for every connector
// except Neon (SQL always asks — enforced client- and server-side).
export const AUTOAPPROVE_CONNECTORS = new Set([
  "github",
  "vercel",
  "netlify",
  "gitlab",
  "supabase",
  "cloudflare",
  "sentry",
  "render",
  "huggingface",
]);

export const hashSessionToken = (token) =>
  createHash("sha256").update(String(token || "")).digest("hex");

const hasForbiddenChars = (value) =>
  [...value].some((ch) => {
    const code = ch.charCodeAt(0);
    return code <= 0x20 || code === 0x7f;
  });

// Validate a vault save the same way pasted tab credentials are
// validated (allowlisted field ids, trimmed, capped, no whitespace).
// Returns { fields } cleaned, or { error }.
export function validateVaultFields(connector, fields) {
  if (!VAULT_CONNECTORS.has(connector))
    return { error: `Unknown connector: ${connector || "(missing)"}` };
  if (!fields || typeof fields !== "object" || Array.isArray(fields))
    return { error: "Provide a fields object with the connector credentials." };
  const clean = {};
  for (const [id, value] of Object.entries(fields)) {
    if (!ALLOWED_IDS.has(id) || typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (trimmed.length > 1024 || hasForbiddenChars(trimmed))
      return { error: `Invalid value for ${id}.` };
    clean[id] = trimmed;
    if (Object.keys(clean).length >= 15) break;
  }
  if (!Object.keys(clean).length)
    return { error: "Paste at least the main credential field." };
  return { fields: clean };
}

const publicUser = (row) =>
  row
    ? {
        id: row.id,
        login: row.login || row.email || null,
        name: row.name || null,
        avatarUrl: row.avatar_url || null,
        email: row.email || null,
        // which identity providers this account can be reached through
        providers: [
          ...(row.github_id ? ["github"] : []),
          ...(row.google_id ? ["google"] : []),
        ],
      }
    : null;

export async function upsertGithubUser(profile) {
  const { rows } = await dbQuery(
    `INSERT INTO nexus_users (github_id, login, name, avatar_url, last_seen_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (github_id) DO UPDATE SET
       login = EXCLUDED.login,
       name = EXCLUDED.name,
       avatar_url = EXCLUDED.avatar_url,
       last_seen_at = now()
     RETURNING id, github_id, login, name, avatar_url`,
    [
      profile.id,
      profile.login,
      profile.name || null,
      profile.avatar_url || null,
    ],
  );
  return publicUser(rows[0]);
}

// Google sign-in. Linking rule: a verified email joins one account — a Google
// identity attaches to the existing row for that email rather than creating a
// second person. A conflict (the row already carries a different Google id, or
// an email that Google has not verified) refuses with a readable sentence
// instead of merging two people quietly.
export async function upsertGoogleUser(profile) {
  const email = String(profile?.email || "").trim().toLowerCase();
  if (!profile?.googleId)
    return { error: "Google did not return an account id. Try again." };
  if (!email || profile.emailVerified !== true)
    return {
      error:
        "Google did not confirm an email address for this account, so Nexus cannot sign you in safely.",
    };
  const existingGoogle = await dbQuery(
    "SELECT id, github_id, google_id, login, name, avatar_url, email FROM nexus_users WHERE google_id = $1",
    [profile.googleId],
  );
  if (existingGoogle.rows[0]) {
    const { rows } = await dbQuery(
      `UPDATE nexus_users SET
         name = COALESCE($2, name),
         avatar_url = COALESCE($3, avatar_url),
         email = $4,
         email_verified = true,
         last_seen_at = now()
       WHERE google_id = $1
       RETURNING id, github_id, google_id, login, name, avatar_url, email`,
      [profile.googleId, profile.name || null, profile.avatarUrl || null, email],
    );
    return { user: publicUser(rows[0]) };
  }
  const existingEmail = await dbQuery(
    "SELECT id, github_id, google_id, login, name, avatar_url, email FROM nexus_users WHERE lower(email) = $1",
    [email],
  );
  if (existingEmail.rows[0]) {
    const row = existingEmail.rows[0];
    if (row.google_id && row.google_id !== profile.googleId)
      return {
        error:
          "This email is already linked to a different Google account. Sign in with that account, or use another address.",
      };
    const { rows } = await dbQuery(
      `UPDATE nexus_users SET
         google_id = $2,
         email = $3,
         email_verified = true,
         name = COALESCE(name, $4),
         avatar_url = COALESCE(avatar_url, $5),
         last_seen_at = now()
       WHERE id = $1
       RETURNING id, github_id, google_id, login, name, avatar_url, email`,
      [row.id, profile.googleId, email, profile.name || null, profile.avatarUrl || null],
    );
    return { user: publicUser(rows[0]) };
  }
  const { rows } = await dbQuery(
    `INSERT INTO nexus_users (google_id, email, email_verified, name, avatar_url, last_seen_at)
     VALUES ($1, $2, true, $3, $4, now())
     ON CONFLICT (google_id) DO UPDATE SET
       email = EXCLUDED.email,
       email_verified = true,
       name = COALESCE(EXCLUDED.name, nexus_users.name),
       avatar_url = COALESCE(EXCLUDED.avatar_url, nexus_users.avatar_url),
       last_seen_at = now()
     RETURNING id, github_id, google_id, login, name, avatar_url, email`,
    [profile.googleId, email, profile.name || null, profile.avatarUrl || null],
  );
  return { user: publicUser(rows[0]) };
}

export async function fetchGithubProfile(token) {
  try {
    const res = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "Nexus",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    if (!body?.id || !body?.login) return null;
    return {
      id: body.id,
      login: body.login,
      name: body.name || null,
      avatar_url: body.avatar_url || null,
    };
  } catch {
    return null;
  }
}

export async function createDbSession(userId) {
  const raw = randomBytes(32).toString("hex");
  await dbQuery(
    "INSERT INTO nexus_sessions (token_hash, user_id) VALUES ($1, $2)",
    [hashSessionToken(raw), userId],
  );
  return raw;
}

export async function deleteDbSession(rawToken) {
  if (!rawToken) return;
  await dbQuery("DELETE FROM nexus_sessions WHERE token_hash = $1", [
    hashSessionToken(rawToken),
  ]);
}

export async function userFromToken(rawToken) {
  if (!rawToken || !accountsEnabled()) return null;
  const { rows } = await dbQuery(
    `SELECT u.id, u.login, u.name, u.avatar_url
     FROM nexus_sessions s
     JOIN nexus_users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashSessionToken(rawToken)],
  );
  return publicUser(rows[0]);
}

export function sessionTokenFromRequest(req) {
  return parseCookies(req)[USER_SESSION_COOKIE] || "";
}

export async function userFromRequest(req) {
  return userFromToken(sessionTokenFromRequest(req));
}

// --- Token vault -------------------------------------------------------------

export async function saveUserToken(userId, connector, fields) {
  await dbQuery(
    `INSERT INTO nexus_user_tokens (user_id, connector, fields_enc, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (user_id, connector) DO UPDATE SET
       fields_enc = EXCLUDED.fields_enc,
       updated_at = now()`,
    [userId, connector, encryptSecret(JSON.stringify(fields))],
  );
}

export async function listUserTokenConnectors(userId) {
  const { rows } = await dbQuery(
    "SELECT connector FROM nexus_user_tokens WHERE user_id = $1 ORDER BY connector",
    [userId],
  );
  return rows.map((r) => r.connector);
}

export async function deleteUserToken(userId, connector) {
  await dbQuery(
    "DELETE FROM nexus_user_tokens WHERE user_id = $1 AND connector = $2",
    [userId, connector],
  );
}

function decryptFields(fieldsEnc) {
  try {
    const parsed = JSON.parse(decryptSecret(fieldsEnc) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

// All vault credentials for a user, flattened to the field-id map the
// connector token getters already understand (vercel, supabaseUrl, …).
export async function getAllUserTokenFields(userId) {
  const { rows } = await dbQuery(
    "SELECT fields_enc FROM nexus_user_tokens WHERE user_id = $1",
    [userId],
  );
  const out = {};
  for (const row of rows) Object.assign(out, decryptFields(row.fields_enc));
  return out;
}

// --- Server-side auto-approve preferences ------------------------------------

export async function getAutoApprove(userId) {
  const { rows } = await dbQuery(
    "SELECT connector, enabled FROM nexus_autoapprove WHERE user_id = $1",
    [userId],
  );
  const out = {};
  for (const row of rows) out[row.connector] = !!row.enabled;
  return out;
}

export async function setAutoApprovePref(userId, connector, enabled) {
  await dbQuery(
    `INSERT INTO nexus_autoapprove (user_id, connector, enabled)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, connector) DO UPDATE SET enabled = EXCLUDED.enabled`,
    [userId, connector, !!enabled],
  );
}

// --- Account deletion (cascades sessions, vault, prefs, workspace) ----------

export async function deleteUser(userId) {
  await dbQuery("DELETE FROM nexus_users WHERE id = $1", [userId]);
}

// --- Request-context enrichment ----------------------------------------------
// Merge the signed-in user's vault credentials under any pasted-in-tab
// credentials (tab paste wins per field; vault beats shared env).
// Fail-soft: any DB problem leaves the context exactly as it was, so
// connector routes keep working with env credentials.
export async function enrichContextWithVault(req, ctx) {
  if (!accountsEnabled()) return ctx;
  try {
    const user = await userFromRequest(req);
    if (!user) return ctx;
    const vaultTokens = await getAllUserTokenFields(user.id);
    ctx.user = { id: user.id, login: user.login };
    ctx.connectorTokens = { ...vaultTokens, ...(ctx.connectorTokens || {}) };
  } catch {
    /* fail soft: env fallback still applies */
  }
  return ctx;
}
