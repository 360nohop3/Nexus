import { allowed } from "../../../lib/access.mjs";
import { connectorsStatus, connectorCatalog } from "../../../lib/connectors.mjs";
import { requestGithubTokenFromRequest } from "../../../lib/github-oauth.mjs";
import { runWithRequestContext } from "../../../lib/request-context.mjs";
import { requestContextFromRequest } from "../../../lib/request-tokens.mjs";

// Boolean-only connector status for the Connectors panel (the Top 10
// coding connectors). Tokens never leave the server; at most the
// connected account login / safe host hints are reported.
export default async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (req.method !== "GET")
    return res.status(405).json({ error: "Method not allowed" });
  const ctx = requestContextFromRequest(req, requestGithubTokenFromRequest(req));
  try {
    res
      .status(200)
      .json(await runWithRequestContext(ctx, () => connectorsStatus()));
  } catch {
    res.status(200).json({
      connectors: runWithRequestContext(ctx, () => connectorCatalog()),
      github: { configured: false, login: null, defaultRepo: null },
      vercel: { configured: false, team: null },
    });
  }
}
