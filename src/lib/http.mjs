import { isIP } from "node:net";
import { fail } from "./errors.mjs";
export function clientIP(req) {
  const h = req.headers || {};
  const onVercel = process.env.VERCEL === "1";
  const raw = onVercel
    ? h["x-vercel-forwarded-for"]
    : process.env.NEXUS_TRUST_PROXY === "1"
      ? h["x-forwarded-for"]
      : null;
  const chain =
    typeof raw === "string"
      ? raw.split(",").map((value) => value.trim()).filter(Boolean)
      : [];
  // Vercel overwrites x-vercel-forwarded-for at the edge, so its first entry is
  // the client. A generic trusted proxy *appends* the address it saw to an
  // X-Forwarded-For header the caller controls: everything to the left of its
  // own entry can be invented, so only the rightmost value is worth trusting.
  const ip = onVercel ? chain[0] || "" : chain.at(-1) || "";
  return isIP(ip) ? ip : req.socket?.remoteAddress || "local";
}
const buckets = new Map();
const LIMIT_WINDOW_MS = 60000;
const limitFor = (scope) => (scope === "media" ? 120 : 30);

// Fixed-window counter in Postgres when the accounts database exists, so a limit
// survives a deploy and is shared across serverless instances. No database means
// the old per-instance Map, which is honest but weaker — the two paths return the
// same answer shape, so a route never has to know which one it got.
async function sharedCount(id, windowMs) {
  // lazy on purpose: routes that never touch accounts must not pay for `pg`
  let db;
  try {
    db = await import("./db.mjs");
  } catch {
    return null;
  }
  if (!db.accountsEnabled()) return null;
  try {
    const { dbQuery } = db;
    const { rows } = await dbQuery(
      `INSERT INTO nexus_rate_limits (bucket, count, reset_at)
       VALUES ($1, 1, now() + ($2 || ' milliseconds')::interval)
       ON CONFLICT (bucket) DO UPDATE SET
         count = CASE WHEN nexus_rate_limits.reset_at <= now() THEN 1 ELSE nexus_rate_limits.count + 1 END,
         reset_at = CASE WHEN nexus_rate_limits.reset_at <= now()
                         THEN now() + ($2 || ' milliseconds')::interval
                         ELSE nexus_rate_limits.reset_at END
       RETURNING count, (extract(epoch FROM reset_at) * 1000)::bigint AS reset_ms`,
      [id, String(windowMs)],
    );
    const row = rows[0];
    if (!row) return null;
    return { count: Number(row.count), resetAt: Number(row.reset_ms) };
  } catch {
    // A limiter that throws must never take the route down: fall back to memory.
    return null;
  }
}

export async function limited(req, res, scope) {
  const id = scope + ":" + clientIP(req);
  const now = Date.now();
  const max = limitFor(scope);
  const shared = await sharedCount(id, LIMIT_WINDOW_MS);
  if (shared) {
    if (shared.count <= max) return false;
    const retryAfter = Math.max(1, Math.ceil((shared.resetAt - now) / 1000));
    res.setHeader("Retry-After", retryAfter);
    fail(req, res, 429, "Rate limit exceeded.", { hint: `Try again in ${retryAfter} s.`, retryAfter });
    return true;
  }
  let b = buckets.get(id);
  if (!b || b.until <= now) {
    if (buckets.size >= 10000) buckets.delete(buckets.keys().next().value);
    b = { until: now + LIMIT_WINDOW_MS, n: 0 };
    buckets.set(id, b);
  }
  if (++b.n <= max) return false;
  const retryAfter = Math.ceil((b.until - now) / 1000);
  res.setHeader("Retry-After", retryAfter);
  fail(req, res, 429, "Rate limit exceeded.", { hint: `Try again in ${retryAfter} s.`, retryAfter });
  return true;
}
export function invalid(req, res, method = "POST") {
  res.setHeader("Cache-Control", "no-store");
  const { origin, host } = req.headers;
  if (
    req.headers["x-nexus"] !== "1" ||
    (origin !== undefined &&
      (!host || ![`https://${host}`, `http://${host}`].includes(origin)))
  ) {
    fail(req, res, 400, "Invalid request origin or header.", {
      hint: 'Send the X-Nexus: 1 header from the app itself.',
    });
    return true;
  }
  if (req.method !== method) {
    res.setHeader("Allow", method);
    fail(req, res, 405, "Method not allowed.");
    return true;
  }
  return false;
}
export function reject(status, message) {
  throw Object.assign(Error(message), { safe: true, status });
}
export async function bytes(stream, max) {
  let n = 0;
  const parts = [];
  if (Number(stream.headers?.["content-length"]) > max)
    reject(413, "Body too large.");
  for await (const chunk of stream) {
    n += chunk.length;
    if (n > max) reject(413, "Body too large.");
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
export function json(data) {
  try {
    return JSON.parse(data);
  } catch {
    reject(400, "Invalid JSON.");
  }
}
export async function handle(req, res, limit, run) {
  try {
    await run(await bytes(req, limit));
  } catch (e) {
    if (res.destroyed) return;
    // same envelope as withErrors: a caught safe error keeps its status, an
    // unexpected one is logged and answered with a plain sentence
    fail(req, res, e.safe ? e.status || 422 : 502, e.safe ? e.message : "Request failed.", {
      code: e.code,
    });
  }
}
