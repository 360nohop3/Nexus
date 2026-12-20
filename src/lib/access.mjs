import { timingSafeEqual } from "node:crypto";
export function allowed(req, res) {
  const key = process.env.NEXUS_ACCESS_KEY;
  res.setHeader("Cache-Control", "no-store");
  if (!key && process.env.NEXUS_REQUIRE_ACCESS_KEY === "1") {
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
