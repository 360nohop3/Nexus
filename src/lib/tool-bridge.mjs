import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import ipaddr from "ipaddr.js";

/* Server-side bridges for the user-operated catalog tools that otherwise
   fetch directly from the browser (n8n webhooks, Supabase PostgREST and
   MCP discovery). Credentials are supplied per request by the user in
   headers, are forwarded only to the endpoint the user named, and are
   never stored or logged. Outbound requests are pinned to a resolved
   public IP so a hostname cannot rebind to a private address between
   validation and connection. */

const fail = (status, message) => {
  throw Object.assign(Error(message), { safe: true, status });
};

export function isPublicAddress(address) {
  try {
    const a = ipaddr.process(address);
    return (
      a.range() === "unicast" &&
      (a.kind() === "ipv4" || a.match(ipaddr.parse("2000::"), 3))
    );
  } catch {
    return false;
  }
}

const blockedHostname = (hostname) => {
  const h = hostname.toLowerCase();
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".lan") ||
    h.endsWith(".home")
  );
};

async function resolvePublic(hostname, lookupImpl = lookup) {
  let rows;
  if (ipaddr.isValid(hostname)) {
    rows = [
      {
        address: hostname,
        family: ipaddr.parse(hostname).kind() === "ipv6" ? 6 : 4,
      },
    ];
  } else {
    try {
      rows = await lookupImpl(hostname, { all: true, verbatim: true });
    } catch {
      fail(400, "Could not resolve that host. Check the URL and try again.");
    }
  }
  if (!rows?.length || rows.some((r) => !isPublicAddress(r.address)))
    fail(400, "Blocked address. Use a public HTTPS endpoint.");
  return rows;
}

export function validateEndpoint(raw, label = "endpoint") {
  if (typeof raw !== "string" || !raw.trim() || raw.trim().length > 2048)
    fail(400, `Enter a valid HTTPS ${label}.`);
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    fail(400, `Enter a valid HTTPS ${label}.`);
  }
  if (u.protocol !== "https:")
    fail(400, `Enter an HTTPS ${label}. Plain HTTP is blocked.`);
  if (u.username || u.password)
    fail(400, "Put credentials in the header fields, not in the URL.");
  if (u.port) fail(400, "Blocked port. Use the standard HTTPS port.");
  if (blockedHostname(u.hostname))
    fail(400, "Blocked address. Use a public HTTPS endpoint.");
  if (ipaddr.isValid(u.hostname) && !isPublicAddress(u.hostname))
    fail(400, "Blocked address. Use a public HTTPS endpoint.");
  if (
    [...u.searchParams.keys()].some((k) =>
      /secret|key|token|password|auth/i.test(k),
    )
  )
    fail(400, "Put credentials in the header fields, not in the URL.");
  u.hash = "";
  return u;
}

function customHeader(nameRaw, valueRaw, secrets) {
  const name = String(nameRaw || "").trim();
  const value = String(valueRaw || "").trim();
  if (!name && !value) return {};
  if (!name || !value)
    fail(400, "Enter both a header name and value, or neither.");
  if (
    !/^[a-z][a-z0-9-]{0,62}$/i.test(name) ||
    /^(cookie|origin|proxy-|host|sec-|content-length|referer)/i.test(name)
  )
    fail(400, "Invalid custom header name.");
  if (/[\r\n]/.test(value) || value.length > 2048)
    fail(400, "Invalid header value.");
  secrets.push(value);
  return { [name]: value };
}

function scrub(text, secrets) {
  let out = String(text || "");
  for (const s of secrets || [])
    if (s && s.length >= 4) out = out.replaceAll(s, "[redacted]");
  return out;
}

function parseMaybeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/* Default transport: HTTPS pinned to a resolved public IP. */
export async function pinnedRequest(
  url,
  {
    method = "GET",
    headers = {},
    body = null,
    timeoutMs = 20000,
    maxBytes = 1048576,
    lookupImpl = lookup,
  } = {},
) {
  const rows = await resolvePublic(url.hostname, lookupImpl);
  const ip = rows.find((r) => r.family === 4) || rows[0];
  return new Promise((resolve, reject) => {
    const done = (e) => {
      if (e?.safe) return reject(e);
      if (
        e?.name === "TimeoutError" ||
        e?.code === "ABORT_ERR" ||
        /timed out|aborted/i.test(e?.message || "")
      )
        return reject(
          Object.assign(Error("The endpoint timed out."), {
            safe: true,
            status: 504,
          }),
        );
      return reject(e);
    };
    const req = httpsRequest(
      {
        hostname: url.hostname,
        port: 443,
        path: `${url.pathname || "/"}${url.search}`,
        method,
        headers,
        agent: false,
        servername: url.hostname,
        lookup: (_host, _opts, cb) => cb(null, ip.address, ip.family),
        signal: AbortSignal.timeout(timeoutMs),
      },
      (res) => {
        const chunks = [];
        let n = 0;
        res.on("data", (chunk) => {
          n += chunk.length;
          if (n > maxBytes) {
            req.destroy(
              Object.assign(Error("The response was too large."), {
                safe: true,
                status: 413,
              }),
            );
          } else chunks.push(chunk);
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: Buffer.concat(chunks).toString("utf8"),
          }),
        );
        res.on("error", done);
      },
    );
    req.on("error", done);
    if (body) req.write(body);
    req.end();
  });
}

async function call(transport, url, opts, secrets) {
  let r;
  try {
    r = await transport(url, opts);
  } catch (e) {
    if (e?.safe) throw e;
    fail(502, "Could not reach the endpoint. Check the URL and try again.");
  }
  return { ...r, text: scrub(r?.text || "", secrets) };
}

export async function triggerN8n(body, { transport = pinnedRequest } = {}) {
  const url = validateEndpoint(body?.endpoint, "webhook URL");
  const method = body?.method === "GET" ? "GET" : "POST";
  if (body?.method && !["GET", "POST"].includes(body.method))
    fail(400, "Method must be GET or POST.");
  const secrets = [];
  const headers = customHeader(body?.headerName, body?.headerValue, secrets);
  let payload = null;
  if (method === "POST") {
    const raw = body?.payload ?? body?.input ?? "";
    if (typeof raw !== "string" || !raw.trim())
      fail(400, "Enter a JSON payload to send.");
    if (raw.length > 262144) fail(413, "Payload too large.");
    try {
      payload = JSON.stringify(JSON.parse(raw));
    } catch {
      fail(400, "Payload must be valid JSON.");
    }
    headers["Content-Type"] = "application/json";
  }
  const started = Date.now();
  const r = await call(
    transport,
    url,
    { method, headers, body: payload, timeoutMs: 20000, maxBytes: 1048576 },
    secrets,
  );
  const parsed = parseMaybeJson(r.text);
  return {
    tool: "n8n",
    ok: r.status >= 200 && r.status < 300,
    status: r.status,
    ms: Date.now() - started,
    contentType: String(r.headers?.["content-type"] || "")
      .split(";")[0]
      .trim(),
    body: parsed === undefined ? r.text.slice(0, 20000) : parsed,
  };
}

const identifier = (raw, label) => {
  const v = String(raw || "").trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v))
    fail(400, `Use a simple ${label} name with letters, numbers and underscores.`);
  return v;
};

function validateSupabaseKey(key) {
  if (!key) fail(400, "Enter your publishable or anon key.");
  if (/^sb_secret_/i.test(key) || /^sb_service_role/i.test(key))
    fail(400, "Never enter a secret or service-role key. Use a publishable or anon key.");
  if (key.startsWith("sb_publishable_")) {
    if (key.length < 20) fail(400, "That publishable key looks incomplete.");
    return;
  }
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(
        Buffer.from(
          parts[1].replaceAll("-", "+").replaceAll("_", "/"),
          "base64",
        ).toString(),
      );
      if (payload.role === "anon") return;
      if (payload.role === "service_role")
        fail(400, "Never enter a service-role key. Use a publishable or anon key.");
    } catch (e) {
      if (e?.safe) throw e;
    }
  }
  fail(400, "Use a publishable key or a legacy anon JWT.");
}

const SUPABASE_OPS = new Set([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "like",
  "ilike",
]);

export async function querySupabase(body, { transport = pinnedRequest } = {}) {
  const url = validateEndpoint(body?.projectUrl, "Supabase project URL");
  if (!/^[a-z0-9][a-z0-9-]*\.supabase\.(co|in)$/i.test(url.hostname))
    fail(400, "Use a Supabase project URL like https://<project-ref>.supabase.co");
  const key = String(body?.apiKey || "").trim();
  validateSupabaseKey(key);
  const secrets = [key];
  const schema = identifier(body?.schema || "public", "schema");
  const table = identifier(body?.table, "table");
  const columnsRaw = String(body?.columns || "*").trim() || "*";
  const columns =
    columnsRaw === "*"
      ? "*"
      : columnsRaw
          .split(",")
          .map((c) => identifier(c, "column"))
          .join(",");
  const params = new URLSearchParams();
  params.set("select", columns);
  if (String(body?.filterColumn || "").trim()) {
    const col = identifier(body.filterColumn, "filter column");
    const op = String(body?.filterOperator || "eq");
    if (!SUPABASE_OPS.has(op)) fail(400, "Unsupported filter operator.");
    params.set(col, `${op}.${String(body?.filterValue ?? "")}`);
  }
  if (String(body?.orderBy || "").trim()) {
    const col = identifier(body.orderBy, "order column");
    params.set(
      "order",
      `${col}.${body?.orderDirection === "desc" ? "desc" : "asc"}`,
    );
  }
  const pageSize = Number(body?.pageSize || 50);
  const page = Number(body?.page || 1);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100)
    fail(400, "Page size must be between 1 and 100.");
  if (!Number.isInteger(page) || page < 1 || page > 1000)
    fail(400, "Enter a positive page number.");
  const offset = (page - 1) * pageSize;
  const target = new URL(`/rest/v1/${table}`, url.origin);
  target.search = params.toString();
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Accept-Profile": schema,
    Accept: "application/json",
    Prefer: "count=exact",
    Range: `${offset}-${offset + pageSize - 1}`,
  };
  const r = await call(
    transport,
    target,
    { method: "GET", headers, body: null, timeoutMs: 20000, maxBytes: 2097152 },
    secrets,
  );
  const parsed = parseMaybeJson(r.text);
  if (!(r.status >= 200 && r.status < 300)) {
    const message =
      (parsed && typeof parsed === "object" && parsed.message) ||
      `HTTP ${r.status}`;
    return {
      tool: "supabase",
      ok: false,
      status: r.status,
      error: scrub(String(message).slice(0, 500), secrets),
    };
  }
  if (!Array.isArray(parsed))
    fail(502, "Supabase returned an unreadable response.");
  const range = String(r.headers?.["content-range"] || "");
  const totalMatch = range.match(/\/(\d+)$/);
  return {
    tool: "supabase",
    ok: true,
    status: r.status,
    rows: parsed.slice(0, pageSize),
    total: totalMatch ? Number(totalMatch[1]) : null,
    page,
    pageSize,
    schema,
    table,
  };
}

function parseRpc(text, id) {
  const whole = parseMaybeJson(text);
  if (whole && typeof whole === "object") return whole;
  const candidates = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const parsed = parseMaybeJson(line.slice(5).trim());
    if (parsed && typeof parsed === "object") candidates.push(parsed);
  }
  return (
    candidates.find((c) => String(c.id) === String(id)) ||
    candidates.find((c) => c.result !== undefined || c.error !== undefined)
  );
}

async function mcpOpen(body, transport) {
  const url = validateEndpoint(body?.endpoint, "MCP server URL");
  const secrets = [];
  const headers = {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
    ...customHeader(body?.headerName, body?.headerValue, secrets),
  };
  const bearer = String(body?.bearerToken || "").trim();
  if (bearer) {
    if (/[\r\n]/.test(bearer) || bearer.length > 2048)
      fail(400, "Invalid bearer token.");
    secrets.push(bearer);
    headers.Authorization = `Bearer ${bearer}`;
  }
  const timeoutSec = [10, 30, 60].includes(Number(body?.timeoutSec))
    ? Number(body?.timeoutSec)
    : 30;
  const timeoutMs = Math.min(timeoutSec, 30) * 1000;

  const rpc = async (method, params, id, extraHeaders = {}) => {
    const payload = { jsonrpc: "2.0", method };
    if (params !== undefined) payload.params = params;
    if (id !== undefined) payload.id = id;
    const r = await call(
      transport,
      url,
      {
        method: "POST",
        headers: { ...headers, ...extraHeaders },
        body: JSON.stringify(payload),
        timeoutMs,
        maxBytes: 2097152,
      },
      secrets,
    );
    if (r.status >= 400)
      fail(502, `MCP server returned HTTP ${r.status}. Check the URL, token and protocol.`);
    if (id === undefined) return { result: undefined, headers: r.headers };
    const parsed = parseRpc(r.text, id);
    if (!parsed)
      fail(502, "MCP server returned an unreadable response. Use Streamable HTTP, not legacy SSE.");
    if (parsed.error)
      fail(
        502,
        `MCP error: ${String(parsed.error.message || "request failed").slice(0, 300)}`,
      );
    return { result: parsed.result, headers: r.headers };
  };

  const { result, headers: initHeaders } = await rpc(
    "initialize",
    {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "nexus", version: "1.0.0" },
    },
    1,
  );
  const sessionId = initHeaders?.["mcp-session-id"];
  const protocolVersion = result?.protocolVersion;
  const sessionHeaders = {
    ...(protocolVersion ? { "MCP-Protocol-Version": String(protocolVersion) } : {}),
    ...(sessionId ? { "Mcp-Session-Id": String(sessionId) } : {}),
  };
  try {
    await rpc("notifications/initialized", undefined, undefined, sessionHeaders);
  } catch {
    /* Some servers accept tools/list without the notification. */
  }
  const terminate = async () => {
    if (!sessionId) return;
    try {
      await transport(url, {
        method: "DELETE",
        headers: { ...headers, ...sessionHeaders },
        body: null,
        timeoutMs: 5000,
        maxBytes: 65536,
      });
    } catch {
      /* Session termination is best-effort. */
    }
  };
  return { rpc, result, protocolVersion, sessionHeaders, terminate };
}

export async function discoverMcp(body, { transport = pinnedRequest } = {}) {
  const { rpc, result, protocolVersion, sessionHeaders, terminate } =
    await mcpOpen(body, transport);
  const caps = result?.serverCapabilities || result?.capabilities || {};
  const out = {
    tool: "mcp",
    ok: true,
    server: {
      name: String(result?.serverInfo?.name || ""),
      version: String(result?.serverInfo?.version || ""),
      protocolVersion: String(protocolVersion || ""),
    },
    tools: [],
    resources: [],
    prompts: [],
  };
  try {
    if (caps.tools) {
      const { result: listed } = await rpc("tools/list", {}, 2, sessionHeaders);
      out.tools = (listed?.tools || []).map((t) => {
        // MCP Apps: a tool may declare a UI resource (ui://…) to render.
        const meta = t?._meta || {};
        const ui = meta.ui || {};
        const resourceUri =
          typeof ui.resourceUri === "string"
            ? ui.resourceUri
            : typeof meta["ui/resourceUri"] === "string"
              ? meta["ui/resourceUri"]
              : "";
        return {
          name: String(t?.name || ""),
          description: String(t?.description || "").slice(0, 300),
          ...(resourceUri ? { ui: { resourceUri: resourceUri.slice(0, 2048) } } : {}),
        };
      });
    }
    if (caps.resources) {
      const { result: listed } = await rpc("resources/list", {}, 3, sessionHeaders);
      out.resources = (listed?.resources || []).map((r) => ({
        uri: String(r?.uri || ""),
        name: String(r?.name || r?.title || ""),
      }));
    }
    if (caps.prompts) {
      const { result: listed } = await rpc("prompts/list", {}, 4, sessionHeaders);
      out.prompts = (listed?.prompts || []).map((p) => ({
        name: String(p?.name || ""),
        description: String(p?.description || "").slice(0, 300),
      }));
    }
  } finally {
    await terminate();
  }
  return out;
}

export async function readMcpResource(body, { transport = pinnedRequest } = {}) {
  const uri = String(body?.uri || "").trim();
  if (!/^[A-Za-z][A-Za-z0-9+.-]{0,31}:/.test(uri) || uri.length > 2048)
    fail(400, "Invalid MCP resource URI.");
  if (/^(javascript|data|file|vbscript):/i.test(uri))
    fail(400, "That resource URI scheme is not allowed.");
  const { rpc, sessionHeaders, terminate } = await mcpOpen(body, transport);
  try {
    const { result } = await rpc("resources/read", { uri }, 2, sessionHeaders);
    const contents = (Array.isArray(result?.contents) ? result.contents : []).slice(0, 20);
    return {
      tool: "mcp-read",
      ok: true,
      uri,
      mimeType: String(contents[0]?.mimeType || ""),
      contents: contents.map((c) => ({
        uri: String(c?.uri || uri),
        mimeType: String(c?.mimeType || ""),
        text: typeof c?.text === "string" ? c.text.slice(0, 524288) : "",
        ...(typeof c?.blob === "string" && c.blob.length <= 699050
          ? { blob: c.blob }
          : {}),
      })),
    };
  } finally {
    await terminate();
  }
}

export async function callMcp(body, { transport = pinnedRequest } = {}) {
  const name = String(body?.name || "").trim();
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(name))
    fail(400, "Invalid MCP tool name.");
  const args = body?.arguments ?? {};
  if (!args || typeof args !== "object" || Array.isArray(args))
    fail(400, "MCP arguments must be a JSON object.");
  let argJson;
  try {
    argJson = JSON.stringify(args);
  } catch {
    fail(400, "MCP arguments must be JSON.");
  }
  if (argJson.length > 65536) fail(400, "MCP arguments are too large.");
  const { rpc, result, sessionHeaders, terminate } = await mcpOpen(body, transport);
  try {
    const { result: callResult } = await rpc(
      "tools/call",
      { name, arguments: args },
      2,
      sessionHeaders,
    );
    const content = Array.isArray(callResult?.content) ? callResult.content : [];
    const text = content
      .map((c) => (typeof c?.text === "string" ? c.text : JSON.stringify(c)))
      .join("\n")
      .slice(0, 20000);
    return {
      tool: "mcp-call",
      ok: callResult?.isError !== true,
      isError: callResult?.isError === true,
      server: {
        name: String(result?.serverInfo?.name || ""),
        version: String(result?.serverInfo?.version || ""),
      },
      name,
      text,
      structured: callResult?.structuredContent ?? null,
    };
  } finally {
    await terminate();
  }
}

export async function runBridge(body, { transport = pinnedRequest } = {}) {
  if (!body || typeof body !== "object")
    fail(400, "Invalid request body.");
  switch (body.tool) {
    case "n8n":
      return triggerN8n(body, { transport });
    case "supabase":
      return querySupabase(body, { transport });
    case "mcp":
      return discoverMcp(body, { transport });
    case "mcp-call":
      return callMcp(body, { transport });
    case "mcp-read":
      return readMcpResource(body, { transport });
    default:
      fail(400, "Unknown bridge tool. Use n8n, supabase, mcp, mcp-call or mcp-read.");
  }
}
