import { allowed } from "../../../lib/access.mjs";
import { connectorsStatus } from "../../../lib/connectors.mjs";

// Boolean-only connector status for the Connectors panel. Tokens never
// leave the server; at most the connected account login is reported.
export default async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (req.method !== "GET")
    return res.status(405).json({ error: "Method not allowed" });
  try {
    res.status(200).json(await connectorsStatus());
  } catch {
    res.status(200).json({
      github: { configured: false, login: null, defaultRepo: null },
      vercel: { configured: false, team: null },
    });
  }
}
