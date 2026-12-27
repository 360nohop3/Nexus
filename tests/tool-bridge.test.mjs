import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { bridgeHandler } from "../src/pages/api/tools/bridge.js";
import { isPublicAddress } from "../src/lib/tool-bridge.mjs";

delete process.env.NEXUS_ACCESS_KEY;
delete process.env.NEXUS_REQUIRE_ACCESS_KEY;

let ipCounter = 0;
function response() {
  return {
    statusCode: 200,
    headers: {},
    status(n) {
      this.statusCode = n;
      return this;
    },
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end(v) {
      this.data = v;
    },
    json(v) {
      this.data = v;
    },
  };
}

async function call(handler, body, { headers = {}, method = "POST" } = {}) {
  const res = response();
  const req = Object.assign(
    Readable.from([Buffer.from(JSON.stringify(body ?? {}))]),
    {
      method,
      headers: {
        host: "localhost",
        "x-nexus": "1",
        "content-type": "application/json",
        ...headers,
      },
      socket: { remoteAddress: `192.0.2.${++ipCounter}` },
      query: {},
    },
  );
  await handler(req, res);
  return res;
}

const recorder = (impl) => {
  const calls = [];
  const transport = async (url, opts) => {
    calls.push({ url: String(url), href: url.href, opts });
    return impl(url, opts, calls.length);
  };
  transport.calls = calls;
  return transport;
};

test("guards: access key, method and origin", async () => {
  const handler = bridgeHandler(async () => {
    throw Error("transport must not be called");
  });
  process.env.NEXUS_ACCESS_KEY = "test-key";
  assert.equal((await call(handler, { tool: "n8n" })).statusCode, 401);
  delete process.env.NEXUS_ACCESS_KEY;
  assert.equal(
    (await call(handler, { tool: "n8n" }, { method: "GET" })).statusCode,
    405,
  );
  assert.equal(
    (
      await call(handler, { tool: "n8n" }, {
        headers: { origin: "https://elsewhere.invalid" },
      })
    ).statusCode,
    400,
  );
});

test("public address classification", () => {
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("127.0.0.1"), false);
  assert.equal(isPublicAddress("10.0.0.5"), false);
  assert.equal(isPublicAddress("169.254.169.254"), false);
  assert.equal(isPublicAddress("::1"), false);
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
  assert.equal(isPublicAddress("not-an-ip"), false);
});

test("n8n: forwards JSON payload and scrubs echoed secrets", async () => {
  const transport = recorder(async () => ({
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" },
    text: JSON.stringify({ received: true, echo: "shh-secret-value" }),
  }));
  const handler = bridgeHandler(transport);
  const res = await call(handler, {
    tool: "n8n",
    endpoint: "https://hooks.example.com/webhook/abc",
    method: "POST",
    payload: '{"message":"hi"}',
    headerName: "X-Hook-Auth",
    headerValue: "shh-secret-value",
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.data.ok, true);
  assert.equal(res.data.status, 200);
  assert.equal(res.data.body.received, true);
  assert.equal(res.data.body.echo, "[redacted]");
  assert.ok(!JSON.stringify(res.data).includes("shh-secret-value"));
  assert.equal(transport.calls.length, 1);
  const { url, opts } = transport.calls[0];
  assert.equal(url, "https://hooks.example.com/webhook/abc");
  assert.equal(opts.method, "POST");
  assert.equal(opts.headers["X-Hook-Auth"], "shh-secret-value");
  assert.equal(opts.headers["Content-Type"], "application/json");
  assert.equal(opts.body, '{"message":"hi"}');
});

test("n8n: validation blocks unsafe targets before any request", async () => {
  const transport = recorder(async () => {
    throw Error("transport must not be called");
  });
  const handler = bridgeHandler(transport);
  const bodies = [
    { tool: "n8n", endpoint: "http://hooks.example.com/x", payload: "{}" },
    { tool: "n8n", endpoint: "https://user:pw@hooks.example.com/x", payload: "{}" },
    { tool: "n8n", endpoint: "https://localhost:5678/webhook", payload: "{}" },
    { tool: "n8n", endpoint: "https://127.0.0.1/webhook", payload: "{}" },
    { tool: "n8n", endpoint: "https://hooks.example.com/x?token=abc", payload: "{}" },
    { tool: "n8n", endpoint: "https://hooks.example.com/x", payload: "not json" },
    { tool: "n8n", endpoint: "https://hooks.example.com/x", payload: "{}", headerName: "Cookie", headerValue: "a=b" },
  ];
  for (const body of bodies) {
    const res = await call(handler, body);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
    assert.match(res.data.error, /HTTPS|credentials|Blocked|JSON|header/i);
  }
  assert.equal(transport.calls.length, 0);
});

const b64url = (obj) =>
  Buffer.from(JSON.stringify(obj)).toString("base64url");
const jwtWithRole = (role) =>
  `${b64url({ alg: "HS256" })}.${b64url({ role })}.signature`;

test("supabase: key rules reject secret and service-role keys", async () => {
  const transport = recorder(async () => {
    throw Error("transport must not be called");
  });
  const handler = bridgeHandler(transport);
  const base = {
    tool: "supabase",
    projectUrl: "https://abcdef.supabase.co",
    table: "users",
  };
  for (const apiKey of [
    "sb_secret_abcdef123456",
    jwtWithRole("service_role"),
    "just-a-string",
    "",
  ]) {
    const res = await call(handler, { ...base, apiKey });
    assert.equal(res.statusCode, 400, apiKey);
  }
  assert.equal(transport.calls.length, 0);
});

test("supabase: builds PostgREST query and returns rows with total", async () => {
  const key = "sb_publishable_testkey123456";
  const transport = recorder(async () => ({
    status: 200,
    headers: { "content-range": "10-19/42" },
    text: JSON.stringify([{ id: 11, name: "Ada" }]),
  }));
  const handler = bridgeHandler(transport);
  const res = await call(handler, {
    tool: "supabase",
    projectUrl: "https://abcdef.supabase.co",
    apiKey: key,
    schema: "public",
    table: "users",
    columns: "id, name",
    filterColumn: "name",
    filterOperator: "ilike",
    filterValue: "%ada%",
    orderBy: "id",
    orderDirection: "desc",
    page: 2,
    pageSize: 10,
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.data.ok, true);
  assert.deepEqual(res.data.rows, [{ id: 11, name: "Ada" }]);
  assert.equal(res.data.total, 42);
  assert.ok(!JSON.stringify(res.data).includes(key));
  assert.equal(transport.calls.length, 1);
  const { url, opts } = transport.calls[0];
  const target = new URL(url);
  assert.equal(target.pathname, "/rest/v1/users");
  assert.equal(target.searchParams.get("select"), "id,name");
  assert.equal(target.searchParams.get("name"), "ilike.%ada%");
  assert.equal(target.searchParams.get("order"), "id.desc");
  assert.equal(opts.headers.apikey, key);
  assert.equal(opts.headers.Range, "10-19");
  assert.equal(opts.headers.Prefer, "count=exact");
});

test("supabase: accepts a legacy anon JWT and surfaces upstream errors without the key", async () => {
  const key = jwtWithRole("anon");
  const okTransport = recorder(async () => ({
    status: 200,
    headers: {},
    text: "[]",
  }));
  let res = await call(bridgeHandler(okTransport), {
    tool: "supabase",
    projectUrl: "https://abcdef.supabase.co",
    apiKey: key,
    table: "notes",
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.data.rows, []);

  const errTransport = recorder(async () => ({
    status: 401,
    headers: {},
    text: JSON.stringify({ message: "Invalid API key", echoed: key }),
  }));
  res = await call(bridgeHandler(errTransport), {
    tool: "supabase",
    projectUrl: "https://abcdef.supabase.co",
    apiKey: key,
    table: "notes",
  });
  assert.equal(res.data.ok, false);
  assert.equal(res.data.status, 401);
  assert.ok(!JSON.stringify(res.data).includes(key));

  const badHost = await call(bridgeHandler(okTransport), {
    tool: "supabase",
    projectUrl: "https://example.com",
    apiKey: key,
    table: "notes",
  });
  assert.equal(badHost.statusCode, 400);
});

test("mcp: initialize, notification, tools/list over SSE with session header", async () => {
  const transport = recorder(async (url, opts) => {
    const payload = JSON.parse(opts.body || "{}");
    if (opts.method === "DELETE")
      return { status: 204, headers: {}, text: "" };
    if (payload.method === "initialize")
      return {
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "mcp-session-id": "sess-42",
        },
        text:
          'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":' +
          '{"protocolVersion":"2025-03-26","serverInfo":{"name":"demo","version":"2.0"},' +
          '"capabilities":{"tools":{},"prompts":{}}}}\n\n',
      };
    if (payload.method === "notifications/initialized")
      return { status: 202, headers: {}, text: "" };
    if (payload.method === "tools/list")
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        text: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          result: {
            tools: [
              {
                name: "echo",
                description: "Echo text back",
                inputSchema: { type: "object" },
              },
            ],
          },
        }),
      };
    if (payload.method === "prompts/list")
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        text: JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          result: { prompts: [{ name: "greet", description: "Greet" }] },
        }),
      };
    throw Error("unexpected payload " + payload.method);
  });
  const handler = bridgeHandler(transport);
  const res = await call(handler, {
    tool: "mcp",
    endpoint: "https://mcp.example.com/mcp",
    bearerToken: "mcp-secret-token",
  });
  assert.equal(res.statusCode, 200, JSON.stringify(res.data));
  assert.equal(res.data.server.name, "demo");
  assert.equal(res.data.server.protocolVersion, "2025-03-26");
  assert.deepEqual(res.data.tools, [
    { name: "echo", description: "Echo text back" },
  ]);
  assert.deepEqual(res.data.prompts, [{ name: "greet", description: "Greet" }]);
  assert.ok(!JSON.stringify(res.data).includes("mcp-secret-token"));
  const listCall = transport.calls.find(
    (c) => JSON.parse(c.opts.body || "{}").method === "tools/list",
  );
  assert.equal(listCall.opts.headers["Mcp-Session-Id"], "sess-42");
  assert.equal(
    listCall.opts.headers["MCP-Protocol-Version"],
    "2025-03-26",
  );
  assert.equal(
    listCall.opts.headers.Authorization,
    "Bearer mcp-secret-token",
  );
  assert.ok(
    transport.calls.some((c) => c.opts.method === "DELETE"),
    "session terminated",
  );
});

test("mcp: initialize failure is a generic safe error", async () => {
  const transport = recorder(async () => ({
    status: 404,
    headers: {},
    text: "nothing here token=abc123",
  }));
  const res = await call(bridgeHandler(transport), {
    tool: "mcp",
    endpoint: "https://mcp.example.com/mcp",
    bearerToken: "abc123",
  });
  assert.equal(res.statusCode, 502);
  assert.match(res.data.error, /HTTP 404/);
  assert.ok(!res.data.error.includes("abc123"));
});

test("unknown bridge tool is rejected", async () => {
  const res = await call(bridgeHandler(async () => ({})), { tool: "nope" });
  assert.equal(res.statusCode, 400);
  assert.match(res.data.error, /Unknown bridge tool/);
});

test("mcp-call: initialize, notification, tools/call with session header", async () => {
  const transport = recorder(async (url, opts) => {
    const payload = JSON.parse(opts.body || "{}");
    if (opts.method === "DELETE")
      return { status: 204, headers: {}, text: "" };
    if (payload.method === "initialize")
      return {
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "mcp-session-id": "sess-7",
        },
        text:
          'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":' +
          '{"protocolVersion":"2025-03-26","serverInfo":{"name":"demo2","version":"1.0"},' +
          '"capabilities":{"tools":{}}}}\n\n',
      };
    if (payload.method === "notifications/initialized")
      return { status: 202, headers: {}, text: "" };
    if (payload.method === "tools/call") {
      assert.equal(payload.params.name, "echo");
      assert.deepEqual(payload.params.arguments, { text: "hi" });
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        text: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          result: {
            content: [{ type: "text", text: "hello back" }],
            structuredContent: { echo: "hi" },
          },
        }),
      };
    }
    throw Error("unexpected payload " + payload.method);
  });
  const handler = bridgeHandler(transport);
  const res = await call(handler, {
    tool: "mcp-call",
    endpoint: "https://mcp.example.com/mcp",
    bearerToken: "call-secret",
    name: "echo",
    arguments: { text: "hi" },
  });
  assert.equal(res.statusCode, 200, JSON.stringify(res.data));
  assert.equal(res.data.ok, true);
  assert.equal(res.data.name, "echo");
  assert.equal(res.data.text, "hello back");
  assert.deepEqual(res.data.structured, { echo: "hi" });
  assert.equal(res.data.server.name, "demo2");
  assert.ok(!JSON.stringify(res.data).includes("call-secret"));
  const callReq = transport.calls.find(
    (c) => JSON.parse(c.opts.body || "{}").method === "tools/call",
  );
  assert.equal(callReq.opts.headers["Mcp-Session-Id"], "sess-7");
  assert.ok(
    transport.calls.some((c) => c.opts.method === "DELETE"),
    "session terminated",
  );
});

test("mcp-call: invalid tool name and non-object arguments are rejected pre-flight", async () => {
  const handler = bridgeHandler(async () => {
    throw Error("transport must not be called");
  });
  const badName = await call(handler, {
    tool: "mcp-call",
    endpoint: "https://mcp.example.com/mcp",
    name: "bad name!",
    arguments: {},
  });
  assert.equal(badName.statusCode, 400);
  assert.match(badName.data.error, /Invalid MCP tool name/);

  const badArgs = await call(handler, {
    tool: "mcp-call",
    endpoint: "https://mcp.example.com/mcp",
    name: "echo",
    arguments: [1, 2],
  });
  assert.equal(badArgs.statusCode, 400);
  assert.match(badArgs.data.error, /JSON object/);
});
