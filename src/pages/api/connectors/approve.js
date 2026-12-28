import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { invalid, handle, json, limited, reject } from "../../../lib/http.mjs";
import { consumeApproval } from "../../../lib/connectors.mjs";
import { requestGithubTokenFromRequest } from "../../../lib/github-oauth.mjs";
import { runWithRequestContext } from "../../../lib/request-context.mjs";
import { requestContextFromRequest } from "../../../lib/request-tokens.mjs";
import { enrichContextWithVault } from "../../../lib/accounts.mjs";

// Consume a pending write confirmation created by gateWrite() in
// connectors.mjs. The request carries only {id, decision} — never tool
// arguments. The id is either an in-memory approval id or a stateless
// HMAC-signed token carrying the exact intent (see connectors.mjs);
// either way the action that runs is exactly the approved one, once,
// before it expires, and any tampering fails signature verification.
// Body cap fits the largest signed token (platform limit ~4.5 MB).
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res) || await limited(req, res, "connectors-approve")) return;
  return handle(req, res, 4000000, async (data) => {
    const body = json(data);
    if (
      typeof body?.id !== "string" ||
      !body.id ||
      !["approve", "reject"].includes(body.decision)
    )
      reject(400, "Provide {id, decision: 'approve'|'reject'}.");
    // Execution reads credentials from the approving visitor's own
    // connected GitHub (their encrypted cookie) before env fallback.
    res.json(
      await runWithRequestContext(
        await enrichContextWithVault(
          req,
          requestContextFromRequest(req, requestGithubTokenFromRequest(req)),
        ),
        () => consumeApproval(body.id, body.decision),
      ),
    );
  });
}

export default withErrors(handler);
