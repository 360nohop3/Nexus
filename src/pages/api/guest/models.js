import { withErrors } from "../../../lib/errors.mjs";
import { modeFor } from "../../../lib/capabilities.mjs";
import { invalid, limited } from "../../../lib/http.mjs";
import { allowed } from "../../../lib/access.mjs";
import { request } from "../../../lib/core.mjs";
import { credentials, failure } from "../../../lib/arena.js";

async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || await limited(req, res, "models")) return;
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST")
    return res.status(405).json({ error: "Method not allowed" });
  const auth = credentials(res);
  if (!auth) return;
  const { key, base } = auth;
  try {
    const response = await request(`${base}/models`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return failure(res, response.status);
    const data = await response.json();
    const models = [
      ...new Set(
        (Array.isArray(data.data) ? data.data : [])
          .map((item) => item?.id)
          .filter((id) => typeof id === "string" && id !== "Auto"),
      ),
    ];
    const preferred = process.env.ARENA_DEFAULT_MODEL?.trim();
    const auto =
      (preferred && models.includes(preferred) ? preferred : null) ||
      (models.includes("arena-auto") ? "arena-auto" : null) ||
      models[0] ||
      null;
    return res
      .status(200)
      .json({
        models,
        auto,
        modes: Object.fromEntries(models.map((id) => [id, modeFor(id)])),
      });
  } catch (err) {
    if (err.status) return failure(res, err.status);
    return res.status(502).json({
      error: "Could not reach Arena. Check ARENA_BASE_URL and try again.",
    });
  }
}

export default withErrors(handler);
