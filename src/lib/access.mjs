import { timingSafeEqual } from "node:crypto";
import { clientIP } from "./http.mjs";
// Production must never run open: every API route behind allowed()
// spends provider money (Arena chat/models, media, uploads, provider
// proxies, connector tokens), so without a configured key they are
// disabled outright. Local development (next dev) stays open unless
// NEXUS_REQUIRE_ACCESS_KEY=1. The /api/health probe is the only
// unauthenticated route: it calls no provider and uses no token.
const isProduction = () =>
  process.env.VERCEL_ENV === "production" ||
  process.env.NODE_ENV === "production";

// Running without a password has to be a decision, not an accident: a missing
// NEXUS_ACCESS_KEY still fails closed (503), and the gate only comes off when
// the owner sets NEXUS_PUBLIC=1 on purpose. That keeps a forgotten variable
// from publishing an app that spends the owner's provider credits.
const isPublic = () => (process.env.NEXUS_PUBLIC || "").trim() === "1";
let announced = false;

// A wrong password used to cost nothing: the key is one shared secret, so a
// script could guess against it for as long as it liked. Failures are counted
// per client address in a fixed window, and the limiter answers before the 401
// so a locked-out caller is told to wait instead of being invited to retry.
const FAIL_WINDOW_MS = 60000;
const FAIL_LIMIT = 10;
const failures = new Map(); // ip -> {count, reset}
function failureCount(ip, now = Date.now()) {
  const row = failures.get(ip);
  return row && now < row.reset ? row.count : 0;
}
function noteFailure(ip, now = Date.now()) {
  const row = failures.get(ip);
  if (!row || now >= row.reset) failures.set(ip, { count: 1, reset: now + FAIL_WINDOW_MS });
  else row.count += 1;
  if (failures.size > 5000) {
    for (const [key, value] of failures) if (now >= value.reset) failures.delete(key);
    while (failures.size > 5000) failures.delete(failures.keys().next().value);
  }
}
export const resetAccessFailures = () => failures.clear(); // tests

export function allowed(req, res) {
  const key = process.env.NEXUS_ACCESS_KEY;
  res.setHeader("Cache-Control", "no-store");
  if (isPublic()) {
    if (!announced) {
      announced = true;
      // One line per process, so an open deployment is visible in the logs
      // without drowning them.
      console.warn(
        JSON.stringify({
          event: "access_open",
          reason: "NEXUS_PUBLIC=1",
          environment: process.env.VERCEL_ENV || process.env.NODE_ENV || "local",
        }),
      );
    }
    return true;
  }
  if (
    !key &&
    (process.env.NEXUS_REQUIRE_ACCESS_KEY === "1" || isProduction())
  ) {
    res
      .status(503)
      .json({
        error:
          "Nexus access is disabled until the owner configures NEXUS_ACCESS_KEY.",
      });
    return false;
  }
  if (!key) return true;
  const header = req.headers.authorization || "";
  const supplied = Buffer.from(header),
    expected = Buffer.from(
      "Basic " + Buffer.from("nexus:" + key).toString("base64"),
    );
  const ip = clientIP(req);
  // The lockout comes first: while an address is held, nothing about the
  // password is compared or learned, so a guess cannot be tested cheaply.
  if (failureCount(ip) >= FAIL_LIMIT) {
    res.setHeader("Retry-After", String(FAIL_WINDOW_MS / 1000));
    res.status(429).json({
      error: "Too many wrong passwords. Wait a minute before trying again.",
    });
    return false;
  }
  if (
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
  ) {
    failures.delete(ip); // a good password clears the window
    return true;
  }
  res.setHeader("WWW-Authenticate", 'Basic realm="NEXUS"');
  noteFailure(ip);
  res.status(401).json({ error: "NEXUS access required." });
  return false;
}
