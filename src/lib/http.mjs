import { isIP } from "node:net";
import { fail } from "./errors.mjs";
export function clientIP(req) {
  const h = req.headers || {};
  const raw =
    process.env.VERCEL === "1"
      ? h["x-vercel-forwarded-for"]
      : process.env.NEXUS_TRUST_PROXY === "1"
        ? h["x-forwarded-for"]
        : null;
  const ip = typeof raw === "string" ? raw.split(",")[0].trim() : "";
  return isIP(ip) ? ip : req.socket?.remoteAddress || "local";
}
const buckets = new Map();
export function limited(req, res, scope) {
  const id = scope + ":" + clientIP(req);
  const now = Date.now();
  let b = buckets.get(id);
  if (!b || b.until <= now) {
    if (buckets.size >= 10000) buckets.delete(buckets.keys().next().value);
    b = { until: now + 60000, n: 0 };
    buckets.set(id, b);
  }
  if (++b.n <= (scope === "media" ? 120 : 30)) return false;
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
