import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { allowed } from "../src/lib/access.mjs";
import { credentials, failure } from "../src/lib/arena.js";
import session from "../src/pages/api/session.js";
import events from "../src/pages/api/runs/[id]/events.js";
import convert from "../src/pages/api/convert/[format].js";
import metrics from "../src/pages/api/tools/metrics.js";
import proxy from "../src/pages/api/tools/proxy/[id].js";
import web from "../src/pages/api/tools/web.js";
import chat from "../src/pages/api/guest/chat.js";
import upload from "../src/pages/api/guest/upload.js";
import { extract } from "../src/lib/files.mjs";
for (const k of [
  "NEXUS_ACCESS_KEY",
  "NEXUS_REQUIRE_ACCESS_KEY",
  "ARENA_BASE_URL",
  "CLAMSCAN_PATH",
  "QDRANT_URL",
])
  delete process.env[k];
const bin = { "content-type": "application/octet-stream" };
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
async function call(
  fn,
  { method = "POST", headers = {}, query = {}, data = "", body } = {},
) {
  const res = response();
  const req = Object.assign(Readable.from([Buffer.from(data)]), {
    method,
    headers: {
      host: "localhost",
      "x-nexus": "1",
      "content-type": "application/json",
      ...headers,
    },
    query,
    body,
  });
  await fn(req, res);
  return res;
}
for (const fn of [session, events, convert, metrics, proxy, web])
  test(
    "guards " + [session, events, convert, metrics, proxy, web].indexOf(fn),
    async () => {
      const method = [session, events].includes(fn) ? "GET" : "POST";
      process.env.NEXUS_ACCESS_KEY = "test";
      assert.equal((await call(fn, { method })).statusCode, 401);
      delete process.env.NEXUS_ACCESS_KEY;
      assert.equal((await call(fn, { method: "PUT" })).statusCode, 405);
      for (const headers of [
        { "x-nexus": "" },
        { origin: "https://elsewhere.invalid" },
      ])
        assert.equal((await call(fn, { method, headers })).statusCode, 400);
      assert.equal(
        (
          await call(fn, {
            method,
            query: { id: "exa" },
            headers: { "content-length": "26000000" },
          })
        ).statusCode,
        413,
      );
    },
  );
test("access and Arena mapping", () => {
  const r = response();
  process.env.NEXUS_REQUIRE_ACCESS_KEY = "1";
  assert.equal(allowed({ headers: {} }, r), false);
  assert.equal(r.statusCode, 503);
  delete process.env.NEXUS_REQUIRE_ACCESS_KEY;
  process.env.NEXUS_ACCESS_KEY = "test";
  for (const s of ["fail", "test"])
    assert.equal(
      allowed(
        {
          headers: {
            authorization:
              "Basic " + Buffer.from("nexus:" + s).toString("base64"),
          },
        },
        r,
      ),
      s === "test",
    );
  delete process.env.NEXUS_ACCESS_KEY;
  process.env.ARENA_API_KEY = ' "Bearer abcdefgh" ';
  assert.equal(credentials(r).key.length, 8);
  failure(r, 402);
  assert.equal(r.statusCode, 402);
  failure(r, 500);
  assert.equal(r.statusCode, 502);
});
test("terminal SSE and metrics/session opt in", async () => {
  const method = "GET";
  const r = await call(events, { method });
  assert.match(r.data, /retry: 15000/);
  assert.match(r.data, /"Failed"/);
  process.env.NEXUS_METRICS = "1";
  assert.equal((await call(session, { method })).data.metrics, true);
  assert.equal((await call(metrics, { data: "{}" })).statusCode, 400);
  assert.equal(
    (
      await call(metrics, {
        data: JSON.stringify({ id: "python", ms: 10, failed: false }),
      })
    ).statusCode,
    204,
  );
  delete process.env.NEXUS_METRICS;
});
test("conversion inputs", async () => {
  const send = (format, data) =>
    call(convert, { query: { format }, headers: bin, data });
  assert.equal((await send("unsupported", "x")).statusCode, 501);
  assert.equal((await send("Pandas", Buffer.alloc(4194305))).statusCode, 413);
  assert.equal((await send("Pandas", "a,b")).data, "a\tb");
  assert.match((await send("Plotly", "<x>,3")).data, /&lt;x&gt;/);
  for (const [format, ext] of [
    ["python-docx", "docx"],
    ["openpyxl", "xlsx"],
  ]) {
    const r = await send(format, "hello");
    assert.match(await extract({ buffer: r.data, name: "a." + ext }), /hello/);
  }
  const stream = "BT /F1 12 Tf 20 20 Td (hello) Tj ET";
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (const obj of [
    "/Type /Catalog /Pages 2 0 R",
    "/Type /Pages /Kids [3 0 R] /Count 1",
    "/Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >>",
    `/Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "/Type /Font /Subtype /Type1 /BaseFont /Helvetica",
  ]) {
    offsets.push(pdf.length);
    pdf += `${offsets.length} 0 obj\n<< ${obj}${obj.endsWith("endstream") ? "" : " >>"}\nendobj\n`;
  }
  const pos = pdf.length;
  pdf +=
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets.map((x) => String(x).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${pos}\n%%EOF`;
  assert.match((await send("PyMuPDF", pdf)).data, /hello/);
});
test("all providers restricted and response contains no credentials", async (t) => {
  let target;
  const secret = "fixture-value";
  t.mock.method(globalThis, "fetch", async (url, o) => {
    target = new URL(url).hostname;
    assert.equal(o.redirect, "error");
    return Response.json({
      results: [{ title: "ok" }],
      data: { web: [{ title: "ok" }] },
    });
  });
  for (const [id, host] of Object.entries({
    exa: "api.exa.ai",
    firecrawl: "api.firecrawl.dev",
    tavily: "api.tavily.com",
    whisper: "api.openai.com",
    unstructured: "api.unstructuredapp.io",
  })) {
    const multi = ["whisper", "unstructured"].includes(id);
    const r = await call(proxy, {
      query: { id },
      headers: {
        "x-provider-key": secret,
        ...(multi ? { "content-type": "multipart/form-data; boundary=a" } : {}),
      },
      data: multi ? "--a--" : '{"query":"ok"}',
    });
    assert.equal(r.statusCode, 200);
    assert.equal(target, host);
    assert.ok(!r.data.includes(secret));
  }
  process.env.EXA_API_KEY = secret;
  const r = await call(web, { data: '{"provider":"Exa","query":"ok"}' });
  assert.equal(r.data.results[0].title, "ok");
  assert.ok(
    !JSON.stringify((await call(session, { method: "GET" })).data).includes(
      secret,
    ),
  );
  delete process.env.EXA_API_KEY;
});
test("upload and fallback chat", async (t) => {
  const r = await call(upload, {
    headers: { ...bin, "x-name": "a.txt", "x-question": "needle" },
    data: "x".repeat(14000) + " needle",
  });
  assert.match(r.data.text, /needle/);
  process.env.ARENA_API_KEY = "fixture";
  const body = {
    model: "mock",
    messages: [{ role: "user", content: "hello" }],
  };
  assert.equal((await call(chat, { body: {} })).statusCode, 400);
  t.mock.method(globalThis, "fetch", async (_, o) => {
    const p = JSON.parse(o.body);
    return p.tools || Array.isArray(p.messages.at(-1).content)
      ? new Response("", { status: 422 })
      : Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  assert.match(
    (await call(chat, { body })).data.text,
    /compatibility mode[\s\S]*ok$/,
  );
  body.messages[0].content = [
    { type: "text", text: "hello" },
    { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } },
  ];
  assert.equal((await call(chat, { body })).statusCode, 422);
});
import { limited } from "../src/lib/http.mjs";
test("HTML file requests receive the maximum 16000-token budget and complete a downloadable artifact", async (t) => {
  process.env.ARENA_API_KEY = "fixture";
  t.after(() => delete process.env.ARENA_API_KEY);
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const payload = JSON.parse(options.body);
    sent.push(payload);
    if (sent.length === 1)
      return Response.json({
        model: "mock",
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: "file-1",
                  type: "function",
                  function: {
                    name: "create_file",
                    arguments: JSON.stringify({
                      name: "index.html",
                      content: "<!doctype html><h1>Sample</h1>",
                    }),
                  },
                },
              ],
            },
          },
        ],
      });
    return Response.json({
      model: "mock",
      choices: [{ message: { content: "Created index.html." } }],
    });
  });
  const result = await call(chat, {
    body: {
      model: "html-budget-mock",
      messages: [
        { role: "user", content: "Create me a sample website html" },
      ],
      max_tokens: 128,
    },
  });
  assert.equal(result.statusCode, 200);
  assert.equal(sent[0].max_tokens, 16000);
  assert.equal(result.data.artifacts.length,1);
  assert.equal(Buffer.from(result.data.artifacts[0].data,"base64").toString(),"<!doctype html><h1>Sample</h1>");
  assert.ok(result.data.text.includes("Files panel: index.html"));
  assert.ok(result.data.text.includes("Created index.html."));
});
test("saas requests receive the maximum 16000-token budget, not the 4000 chat default", async (t) => {
  process.env.ARENA_API_KEY = "fixture";
  t.after(() => delete process.env.ARENA_API_KEY);
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const payload = JSON.parse(options.body);
    sent.push(payload);
    if (sent.length === 1)
      return Response.json({
        model: "mock",
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: "file-1",
                  type: "function",
                  function: {
                    name: "create_file",
                    arguments: JSON.stringify({
                      name: "index.html",
                      content: "<!doctype html><h1>Simple SaaS</h1>",
                    }),
                  },
                },
              ],
            },
          },
        ],
      });
    return Response.json({
      model: "mock",
      choices: [{ message: { content: "Created index.html." } }],
    });
  });
  const result = await call(chat, {
    body: {
      model: "saas-budget-mock",
      messages: [{ role: "user", content: "Make me a simple saas" }],
      max_tokens: 128,
    },
  });
  assert.equal(result.statusCode, 200);
  assert.equal(sent[0].max_tokens, 16000);
  assert.equal(result.data.artifacts.length, 1);
  assert.ok(result.data.text.includes("Files panel: index.html"));
});
test("game requests receive the 16000-token file budget, not the chat default", async (t) => {
  // Regression: "Make a game which is actually enjoyable" was not detected
  // as a file task (no html/app keyword), so it got the small chat budget
  // and failed with "reached its output limit".
  process.env.ARENA_API_KEY = "fixture";
  t.after(() => delete process.env.ARENA_API_KEY);
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const payload = JSON.parse(options.body);
    sent.push(payload);
    if (sent.length === 1)
      return Response.json({
        model: "mock",
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: "file-1",
                  type: "function",
                  function: {
                    name: "create_file",
                    arguments: JSON.stringify({
                      name: "index.html",
                      content: "<!doctype html><title>Game</title>",
                    }),
                  },
                },
              ],
            },
          },
        ],
      });
    return Response.json({
      model: "mock",
      choices: [{ message: { content: "Created index.html." } }],
    });
  });
  const result = await call(chat, {
    body: {
      model: "game-budget-mock",
      messages: [{ role: "user", content: "Make a game which is actually enjoyable" }],
    },
  });
  assert.equal(result.statusCode, 200);
  assert.equal(sent[0].max_tokens, 16000);
  assert.equal(result.data.artifacts.length, 1);
});
test("chat accepts the UI's 16k output limit and rejects larger values", async (t) => {
  process.env.ARENA_API_KEY = "fixture";
  t.after(() => delete process.env.ARENA_API_KEY);
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json({
      model: "mock",
      choices: [{ message: { content: "Hello." } }],
    });
  });
  const body = {
    model: "token-budget-mock",
    messages: [{ role: "user", content: "Say hello." }],
    max_tokens: 12000,
  };
  assert.equal((await call(chat, { body })).statusCode, 200);
  assert.equal(sent[0].max_tokens, 12000);
  assert.equal(
    (await call(chat, { body: { ...body, max_tokens: 16001 } })).statusCode,
    400,
  );
});
test("rate limit groups requests by socket IP, not client headers", () => {
  const r = response();
  for (let i = 0; i < 31; i++)
    assert.equal(
      limited({ socket: { remoteAddress: "192.0.2.8" } }, r, "test"),
      i === 30,
    );
  assert.equal(r.statusCode, 429);
  assert.equal(
    limited({ socket: { remoteAddress: "192.0.2.9" } }, r, "test"),
    false,
  );
});
test("upstream echoes and malformed credentials are rejected", async (t) => {
  const fake = "fixture-credential";
  const data = '{"query":"hello"}';
  const query = { id: "exa" };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ value: fake }),
  );
  const r = await call(proxy, {
    query,
    headers: { "x-provider-key": fake },
    data,
  });
  assert.equal(r.statusCode, 502);
  assert.ok(!JSON.stringify(r.data).includes(fake));
  assert.equal(
    (await call(proxy, { query, headers: { "x-provider-key": "short" }, data }))
      .statusCode,
    400,
  );
});
test("lightweight converter identifies itself and processor can be disabled", async (t) => {
  const req = { headers: bin, query: { format: "Pandas" }, data: "x,y\n1,2" };
  delete process.env.NEXUS_PROCESSOR;
  const result = await call(convert, req);
  assert.equal(result.headers["X-Nexus-Converter"], "lightweight");
  process.env.NEXUS_PROCESSOR = "0";
  t.after(() => delete process.env.NEXUS_PROCESSOR);
  assert.equal((await call(convert, req)).statusCode, 501);
  assert.equal((await call(session, { method: "GET" })).data.processor, false);
});
