import { withErrors } from "../../lib/errors.mjs";
import { toolDiagnostics } from "../../lib/tools.mjs";
import { capabilities } from "../../lib/capabilities.mjs";
import { pythonMode } from "../../lib/packages.mjs";
import { sw, processor } from "../../lib/shell.mjs";
import { allowed } from "../../lib/access.mjs";
import { invalid, handle } from "../../lib/http.mjs";
import { providers } from "../../lib/proxy.mjs";
import { requestGithubTokenFromRequest } from "../../lib/github-oauth.mjs";
import { runWithRequestContext } from "../../lib/request-context.mjs";
import { requestContextFromRequest } from "../../lib/request-tokens.mjs";
import { enrichContextWithVault } from "../../lib/accounts.mjs";
export const config = { api: { bodyParser: false } };
async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res, "GET")) return;
  return handle(req, res, 0, async () =>
    runWithRequestContext(
      await enrichContextWithVault(
        req,
        requestContextFromRequest(req, requestGithubTokenFromRequest(req)),
      ),
      () =>
        res.json({
          keys: [...providers.values()]
            .filter((p) => process.env[p.env]?.trim())
            .map((p) => p.name),
          tools: toolDiagnostics(),
          capabilities: capabilities(
            req.query?.model || process.env.ARENA_DEFAULT_MODEL,
            pythonMode,
          ),
          processor: processor(),
          sw,
          metrics: process.env.NEXUS_METRICS === "1",
        }),
    ),
  );
}

export default withErrors(handler);
