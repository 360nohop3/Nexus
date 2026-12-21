import { isIP } from "node:net";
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
  res.setHeader("Retry-After", Math.ceil((b.until - now) / 1000));
  res.status(429).json({ error: "Rate limit exceeded." });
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
    res.status(400).json({ error: "Invalid request origin or header." });
    return true;
  }
  if (req.method !== method) {
    res.setHeader("Allow", method);
    res.status(405).json({ error: "Method not allowed." });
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
    if (!res.destroyed)
      res
        .status(e.safe ? e.status || 422 : 502)
        .json({ error: e.safe ? e.message : "Request failed." });
  }
}
