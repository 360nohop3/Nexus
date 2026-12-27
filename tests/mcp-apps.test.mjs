import test from "node:test";
import assert from "node:assert/strict";
import { createMcpApp, uiTools, mcpAppEndpoint, APP_SANDBOX, artworkPort } from "../public/mcp-apps.mjs";

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    const body = JSON.parse(opts.body || "{}");
    calls.push({ url, body, headers: opts.headers || {} });
    const handler = routes[body.tool];
    if (!handler) return { ok: false, status: 404, json: async () => ({ error: "no route" }) };
    const out = handler(body);
    return { ok: out.ok !== false, status: out.status || 200, json: async () => out.data };
  };
  fn.calls = calls;
  return fn;
}

test("mcpAppEndpoint normalises slashes", () => {
  assert.equal(mcpAppEndpoint(), "/api/tools/bridge");
  assert.equal(mcpAppEndpoint("https://nexus.example/"), "https://nexus.example/api/tools/bridge");
});

test("createMcpApp: discover, call and read go through the bridge with the server URL", async () => {
  const fetch = fakeFetch({
    mcp: () => ({
      data: {
        ok: true,
        server: { name: "demo", version: "2.1" },
        tools: [
          { name: "search", description: "Find things" },
          { name: "dashboard", description: "Live panel", ui: { resourceUri: "ui://demo/dashboard" } },
        ],
      },
    }),
    "mcp-call": (b) => ({ data: { ok: true, name: b.name, text: "42 results", isError: false } }),
    "mcp-read": (b) => ({ data: { ok: true, uri: b.uri, mimeType: "text/html", contents: [{ uri: b.uri, text: "<h1>hi</h1>" }] } }),
  });
  const app = createMcpApp({ endpoint: "https://mcp.example.com/mcp", bearer: "tok", fetch });

  const found = await app.discover();
  assert.equal(found.server.name, "demo");
  const panels = uiTools(found);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].ui.resourceUri, "ui://demo/dashboard");

  const called = await app.callTool("search", { q: "x" });
  assert.equal(called.text, "42 results");

  const resource = await app.readResource("ui://demo/dashboard");
  assert.equal(resource.contents[0].text, "<h1>hi</h1>");

  assert.equal(fetch.calls.length, 3);
  for (const call of fetch.calls) {
    assert.equal(call.url, "/api/tools/bridge");
    assert.equal(call.body.endpoint, "https://mcp.example.com/mcp");
    assert.equal(call.body.bearerToken, "tok");
    assert.equal(call.headers["X-Nexus"], "1");
  }
  assert.deepEqual(
    fetch.calls.map((c) => c.body.tool),
    ["mcp", "mcp-call", "mcp-read"],
  );
});

test("createMcpApp: surfaces bridge errors as thrown errors", async () => {
  const app = createMcpApp({
    endpoint: "https://mcp.example.com/mcp",
    fetch: fakeFetch({ mcp: () => ({ ok: false, status: 502, data: { error: "MCP server returned HTTP 401." } }) }),
  });
  await assert.rejects(() => app.discover(), /HTTP 401/);
});

test("createMcpApp: rejects bad configuration and oversized arguments without calling the bridge", () => {
  assert.throws(() => createMcpApp({ endpoint: "" }), /required/);
  assert.throws(() => createMcpApp({ endpoint: "ftp://x" }), /http/);
  const fetch = fakeFetch({});
  const app = createMcpApp({ endpoint: "https://mcp.example.com/mcp", fetch });
  assert.throws(() => app.callTool("", {}), /Tool name/);
  assert.throws(() => app.callTool("x", { big: "a".repeat(70000) }), /too large/);
  assert.throws(() => app.readResource("javascript:alert(1)"), /URI/);
  assert.equal(fetch.calls.length, 0);
});

test("app sandbox blocks same-origin access", () => {
  assert.match(APP_SANDBOX, /allow-scripts/);
  assert.doesNotMatch(APP_SANDBOX, /allow-same-origin/);
});

test("artworkPort posts the tool result into the app frame", () => {
  const sent = [];
  const frame = { contentWindow: { postMessage: (m, o) => sent.push({ m, o }) } };
  artworkPort(frame).mount("dashboard", { text: "ok" });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].m.method, "ui/initialize");
  assert.equal(sent[1].m.tool, "dashboard");
  assert.deepEqual(sent[1].m.result, { text: "ok" });
  assert.equal(sent[1].o, "*");
});
