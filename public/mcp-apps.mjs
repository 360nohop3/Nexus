// MCP Apps client: talks to Nexus's own /api/tools/bridge so a connected
// MCP server can render a real, interactive panel inside the chat — its
// tools, prompts, resources and (for MCP Apps servers) `ui://` HTML
// resources — without giving the page direct network access to the server.
//
// Kept dependency-free and injectable (fetch included) so it is testable in
// Node and reusable by any surface (liquid-glass canvas, main workspace).

const MAX_TOOL_ARGS = 65536;

function headers(extra) {
  return { "X-Nexus": "1", "Content-Type": "application/json", ...(extra || {}) };
}

export function mcpAppEndpoint(base) {
  return String(base || "").replace(/\/+$/, "") + "/api/tools/bridge";
}

export function createMcpApp({ endpoint, bearer = "", headerName = "", headerValue = "", fetch = globalThis.fetch, base = "" } = {}) {
  const server = String(endpoint || "").trim();
  if (!server) throw new Error("MCP server URL is required.");
  if (!/^https?:\/\//i.test(server)) throw new Error("MCP server URL must be http(s).");
  const url = mcpAppEndpoint(base);

  async function post(body) {
    const res = await fetch(url, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        endpoint: server,
        ...(bearer ? { bearerToken: bearer } : {}),
        ...(headerName && headerValue ? { headerName, headerValue } : {}),
        ...body,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) throw new Error(data?.error || `Bridge returned HTTP ${res.status}.`);
    return data;
  }

  return {
    server,
    discover: () => post({ tool: "mcp" }),
    callTool: (name, args = {}) => {
      if (typeof name !== "string" || !name.trim()) throw new Error("Tool name is required.");
      const json = JSON.stringify(args || {});
      if (json.length > MAX_TOOL_ARGS) throw new Error("Arguments are too large.");
      return post({ tool: "mcp-call", name, arguments: args || {} });
    },
    readResource: (uri) => {
      if (typeof uri !== "string" || !/^[A-Za-z][A-Za-z0-9+.-]{0,31}:/.test(uri))
        throw new Error("Resource URI is required.");
      // Only data-ish schemes; never script or inline HTML-executing ones.
      if (/^(javascript|data|vbscript|file):/i.test(uri))
        throw new Error("Resource URI scheme is not allowed.");
      return post({ tool: "mcp-read", uri });
    },
  };
}

// Which discovered tools render a UI panel (MCP Apps), rather than only text.
export function uiTools(discovered) {
  const tools = Array.isArray(discovered?.tools) ? discovered.tools : [];
  return tools.filter((t) => t?.ui && typeof t.ui.resourceUri === "string" && /^ui:\/\//.test(t.ui.resourceUri));
}

// Apps must run sandboxed: scripts + forms allowed, but no same-origin access
// to the Nexus page (so an app can never read the access key or tokens).
export const APP_SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-downloads";

export function artworkPort(iframe, { origin = "*" } = {}) {
  const send = (message) => {
    try {
      iframe?.contentWindow?.postMessage(message, origin);
    } catch {
      /* frame gone */
    }
  };
  return {
    send,
    // MCP Apps handshake: give the app the tool result it was opened for.
    mount(toolName, result) {
      send({ jsonrpc: "2.0", method: "ui/initialize", params: { client: { name: "nexus", version: "1.0.0" } } });
      send({ type: "nexus:mcp-app", tool: toolName, result });
    },
  };
}
