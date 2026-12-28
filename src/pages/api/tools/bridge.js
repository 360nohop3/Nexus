import { withErrors } from "../../../lib/errors.mjs";
import { allowed } from "../../../lib/access.mjs";
import { invalid, handle, json, limited } from "../../../lib/http.mjs";
import { runBridge } from "../../../lib/tool-bridge.mjs";

export function bridgeHandler(transport) {
  return async function handler(req, res) {
    if (!allowed(req, res)) return;
    if (invalid(req, res) || await limited(req, res, "tools-bridge")) return;
    return handle(req, res, 262144, async (data) => {
      const body = json(data);
      const result = transport
        ? await runBridge(body, { transport })
        : await runBridge(body);
      res.json(result);
    });
  };
}

export default withErrors(bridgeHandler());

export const config = { api: { bodyParser: false } };
