import { allowed } from "../../../lib/access.mjs";
import { connectorsStatus, connectorCatalog } from "../../../lib/connectors.mjs";

// Boolean-only connector status for the Connectors panel (the Top 10
// coding connectors). Tokens never leave the server; at most the
// connected account login / safe host hints are reported.
export default async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (req.method !== "GET")
    return res.status(405).json({ error: "Method not allowed" });
  try {
    res.status(200).json(await connectorsStatus());
  } catch {
    res.status(200).json({
      connectors: connectorCatalog(),
      github: { configured: false, login: null, defaultRepo: null },
      vercel: { configured: false, team: null },
    });
  }
}
