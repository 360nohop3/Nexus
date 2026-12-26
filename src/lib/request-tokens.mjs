// Per-request pasted connector credentials ("paste your token" panel).
//
// The browser may send its own connector credentials for THIS request
// only, in the `x-nexus-connector-tokens` header (base64url JSON). They
// live in the tab's sessionStorage, are never persisted server-side,
// never logged, and only fill gaps the server env leaves: connector
// token getters consult request context before env vars. The GitHub
// connector is deliberately excluded (it has the OAuth button flow).
//
// This mirrors the per-user GitHub token pattern, minus storage: the
// credential exists only for the lifetime of individual API calls the
// user themselves makes from their own browser.

export const ALLOWED_IDS = new Set([
  "vercel",
  "vercelTeam",
  "netlify",
  "netlifySite",
  "gitlab",
  "supabaseUrl",
  "supabaseKey",
  "neon",
  "cloudflare",
  "cloudflareZone",
  "sentry",
  "sentryOrg",
  "render",
  "renderService",
  "huggingface",
]);

const MAX_HEADER_CHARS = 8192;
const MAX_VALUE_CHARS = 1024;
const MAX_ENTRIES = 15;

export function connectorTokensFromRequest(req) {
  const raw = req?.headers?.["x-nexus-connector-tokens"];
  if (typeof raw !== "string" || !raw || raw.length > MAX_HEADER_CHARS)
    return {};
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return {};
  const out = {};
  for (const [id, value] of Object.entries(parsed)) {
    if (!ALLOWED_IDS.has(id) || typeof value !== "string") continue;
    const clean = value.trim();
    if (
      !clean ||
      clean.length > MAX_VALUE_CHARS ||
      /[\s\u0000-\u001f\u007f]/.test(clean)
    )
      continue;
    out[id] = clean;
    if (Object.keys(out).length >= MAX_ENTRIES) break;
  }
  return out;
}

// Build the request context every connector-aware route should run
// with: the visitor's OAuth GitHub token plus any pasted credentials.
export function requestContextFromRequest(req, githubToken = "") {
  return {
    githubToken: githubToken || "",
    connectorTokens: connectorTokensFromRequest(req),
  };
}
