import { timingSafeEqual } from "node:crypto";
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
  if (
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
  )
    return true;
  res.setHeader("WWW-Authenticate", 'Basic realm="NEXUS"');
  res.status(401).json({ error: "NEXUS access required." });
  return false;
}
