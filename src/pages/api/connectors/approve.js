import { allowed } from "../../../lib/access.mjs";
import { invalid, handle, json, limited, reject } from "../../../lib/http.mjs";
import { consumeApproval } from "../../../lib/connectors.mjs";

// Consume a pending write confirmation created by gateWrite() in
// connectors.mjs. The request carries only {id, decision} — never tool
// arguments — so the action that runs is exactly the one stored
// server-side for that id, once, before it expires.
export const config = { api: { bodyParser: false } };
export default async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || limited(req, res, "connectors-approve")) return;
  return handle(req, res, 4096, async (data) => {
    const body = json(data);
    if (
      typeof body?.id !== "string" ||
      !body.id ||
      !["approve", "reject"].includes(body.decision)
    )
      reject(400, "Provide {id, decision: 'approve'|'reject'}.");
    res.json(await consumeApproval(body.id, body.decision));
  });
}
