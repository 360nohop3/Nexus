import test from "node:test";
import assert from "node:assert/strict";
import { LIVE, turn, tool, string, complete, trimHistory, STREAM_IDLE_MS, STREAM_CEILING_MS } from "../src/lib/core.mjs";
import { observe } from "../src/lib/capabilities.mjs";
const call = (args) => ({
  tool_calls: [
    { id: "a", function: { name: "echo", arguments: JSON.stringify(args) } },
  ],
});
test("stream timeouts are idle-based and two attempts fit the route limit", () => {
  // The old fixed 55s total abort killed slow-but-streaming generations.
  assert.ok(STREAM_IDLE_MS < STREAM_CEILING_MS);
  assert.ok(STREAM_IDLE_MS >= 30000, "idle window must tolerate slow first tokens");
  assert.ok(STREAM_CEILING_MS * 2 < 240000, "attempt + one retry must fit maxDuration 240s");
});
test("registered schemas are still sent for models cached as chat-only", async () => {
  observe("known-chat-only", "none");
  let seen;
  await turn(
    { model: "known-chat-only", messages: [{ role: "user", content: "hello" }] },
    [tool("echo", "test", { x: string() }, ["x"], () => true)],
    async (payload) => { seen = payload; return { content: "plain reply" }; },
    () => {},
  );
  assert.deepEqual(seen.tools.map((item) => item.function.name), ["echo"]);
});
test("validate and cap", async () => {
  let n = 0;
  await assert.rejects(
    turn(
      { messages: [] },
      [tool("echo", "test", { x: string() }, ["x"], () => ++n)],
      async () => call(n ? {} : { x: "ok" }),
      () => {},
    ),
    /limit/,
  );
  assert.equal(n, 1);
});
test("tool progress detail names the file and narration, never file content", async () => {
  const events = [];
  let rounds = 0;
  await turn(
    {
      model: "mock",
      messages: [{ role: "user", content: "Create a sample website html" }],
    },
    [
      tool(
        "create_file",
        "Create a file",
        { name: string(), content: string() },
        ["name", "content"],
        ({ name }) => ({ name, downloaded: true }),
      ),
    ],
    async (payload) => {
      rounds++;
      if (payload.messages.at(-1).role === "tool")
        return { content: "Created index.html" };
      return {
        content: "Now creating the file.",
        tool_calls: [
          {
            id: "file",
            function: {
              name: "create_file",
              arguments: JSON.stringify({
                name: "index.html",
                content: "SECRET-CONTENT",
              }),
            },
          },
        ],
      };
    },
    (event) => events.push(event),
  );
  assert.equal(rounds, 2);
  const started = events.find(
    (e) => e.progress?.phase === "started" && e.progress.tool === "create_file",
  );
  assert.equal(started.progress.detail, "index.html · Now creating the file.");
  assert.doesNotMatch(JSON.stringify(events), /SECRET-CONTENT/);
  const completed = events.find(
    (e) => e.progress?.phase === "completed" && e.progress.tool === "create_file",
  );
  assert.equal(completed.progress.detail, "Created index.html.");
});
test("Arena SSE", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n',
      ),
  );
  let text = "";
  await complete({}, {}, (e) => (text += e.delta));
  assert.equal(text, "ok");
});
test("Arena SSE processes a final record without a trailing newline", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        'data: {"model":"gemini-3.8-flash","choices":[{"delta":{"content":"A sample SaaS page"},"finish_reason":"stop"}]}',
      ),
  );
  let text = "";
  const result = await complete({}, {}, (event) => (text += event.delta || ""));
  assert.equal(text, "A sample SaaS page");
  assert.equal(result.content, "A sample SaaS page");
  assert.equal(result.resolved, "gemini-3.8-flash");
});
test("provider output-limit finish is classified instead of accepted as complete", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"x","function":{"name":"create_file","arguments":"{\\"name\\":\\"index.html\\""}}]},"finish_reason":"length"}]}',
      ),
  );
  await assert.rejects(complete({}, {}, () => {}), (error) => {
    assert.equal(error.code, "OUTPUT_TRUNCATED");
    assert.equal(error.safe, true);
    return true;
  });
});
test("provider SSE errors are sanitized", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        'data: {"error":{"message":"private provider detail","status":503}}\n',
      ),
  );
  await assert.rejects(complete({}, {}, () => {}), (error) => {
    assert.equal(error.code, "PROVIDER_STREAM_ERROR");
    assert.equal(error.status, 503);
    assert.doesNotMatch(error.message, /private provider detail/);
    return true;
  });
});
test("file-generation output truncation gets one compact retry", async () => {
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  const result = await turn(
    {
      model: "mock",
      messages: [{ role: "user", content: "Create a sample website html" }],
    },
    [fileTool],
    async (payload) => {
      attempts++;
      assert.match(payload.messages[0].content, /self-contained index.html/);
      if (attempts === 1)
        throw Object.assign(Error("truncated"), {
          code: "OUTPUT_TRUNCATED",
          safe: true,
        });
      if (attempts === 2) {
        assert.match(payload.messages.at(-1).content, /reached the output limit/);
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({ name: "index.html", content: "<h1>Hi</h1>" }),
              },
            },
          ],
        };
      }
      return { content: "Created index.html" };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3);
  assert.ok(events.some((event) => event.delta === "Files panel: index.html\n\n"));
  assert.ok(events.some((event) => event.delta === "Created index.html"));
  assert.equal(result, undefined);
});
test("repeated tool-call truncation retries compactly with escalating instructions", async () => {
  // Reported screenshot: narration, then the file tool call cut at the
  // 4000-token cap; one vague retry re-sent a near-identical oversized
  // call and the turn failed outright. Tool truncations now get two
  // retries, the second significantly stronger, carrying any streamed
  // narration as the assistant turn so it is not repeated.
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  const truncated = (partialContent) =>
    Object.assign(Error("truncated"), {
      code: "OUTPUT_TRUNCATED",
      safe: true,
      partialContent,
      partialToolCall: true,
    });
  await turn(
    {
      model: "mock",
      max_tokens: 4000,
      messages: [{ role: "user", content: "Create a sample website html" }],
    },
    [fileTool],
    async (payload) => {
      attempts++;
      if (attempts === 1) throw truncated("Building now. ");
      if (attempts === 2) {
        // Before asking for something smaller, the turn asks the provider
        // whether it will grant a bigger budget: same conversation, doubled
        // ceiling, no new instruction.
        assert.equal(payload.max_tokens, 8000);
        assert.match(payload.messages.at(-1).content, /Create a sample website html/);
        throw truncated("Building now. ");
      }
      if (attempts === 3) {
        assert.equal(payload.max_tokens, 8000);
        assert.equal(payload.messages.at(-2).role, "assistant");
        assert.equal(payload.messages.at(-2).content, "Building now. ");
        assert.match(payload.messages.at(-1).content, /reached the output limit/);
        assert.match(payload.messages.at(-1).content, /compact, complete file/);
        assert.doesNotMatch(payload.messages.at(-1).content, /second time/);
        throw truncated("Building it now. ");
      }
      if (attempts === 4) {
        assert.match(payload.messages.at(-1).content, /second time/);
        assert.match(payload.messages.at(-1).content, /significantly smaller/);
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({ name: "index.html", content: "<h1>Hi</h1>" }),
              },
            },
          ],
        };
      }
      return { content: "Created index.html" };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 5);
  assert.ok(
    events.some((event) =>
      /The file was cut at 4000 output tokens — retrying once with a 8000-token budget/.test(event.notice || ""),
    ),
  );
  assert.ok(events.some((event) => event.delta === "Files panel: index.html\n\n"));
  assert.ok(events.some((event) => event.delta === "Created index.html"));
});
test("provider stream error during a file task retries once with a shorter file", async () => {
  // Regression: Arena streamed an error after ~32s generating a SaaS page
  // ("Can you make me a simple saas html") and the turn failed immediately
  // because PROVIDER_STREAM_ERROR was not a retried code.
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  await turn(
    {
      model: "mock",
      messages: [{ role: "user", content: "Can you make me a simple saas html" }],
    },
    [fileTool],
    async (payload) => {
      attempts++;
      if (attempts === 1)
        throw Object.assign(Error("Arena returned an error while generating"), {
          code: "PROVIDER_STREAM_ERROR",
          safe: true,
          status: 503,
        });
      if (attempts === 2) {
        assert.match(payload.messages.at(-1).content, /did not complete while the provider was generating/);
        assert.match(payload.messages.at(-1).content, /shorter, complete file/);
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({ name: "index.html", content: "<h1>Hi</h1>" }),
              },
            },
          ],
        };
      }
      return { content: "Created index.html" };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3);
  assert.ok(events.some((event) => event.delta === "Files panel: index.html\n\n"));
  assert.ok(events.some((event) => event.delta === "Created index.html"));
});
test("provider timeout during a file task retries once with a shorter-file instruction", async () => {
  // Regression: "Make me a saas" waited 111s = 2 x 55s. The 55s total abort
  // killed a slow-but-healthy generation and the retry repeated the same
  // oversized job. Arena caps one response at 4000 tokens, so the budget
  // is clamped to the cap up front and the retry asks for a shorter file.
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  await turn(
    {
      model: "mock",
      max_tokens: 16000,
      messages: [{ role: "user", content: "Make me a saas" }],
    },
    [fileTool],
    async (payload) => {
      attempts++;
      if (attempts === 1) {
        assert.equal(payload.max_tokens, 4000);
        throw Object.assign(Error("Arena timed out. Please retry."), {
          code: "ARENA_TIMEOUT",
          safe: true,
        });
      }
      if (attempts === 2) {
        assert.equal(payload.max_tokens, 4000);
        assert.match(payload.messages.at(-1).content, /did not complete while the provider was generating/);
        assert.match(payload.messages.at(-1).content, /shorter, complete file/);
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({ name: "index.html", content: "<h1>Hi</h1>" }),
              },
            },
          ],
        };
      }
      return { content: "Created index.html" };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3);
  assert.ok(events.some((event) => event.delta === "Files panel: index.html\n\n"));
  assert.ok(events.some((event) => event.delta === "Created index.html"));
});
test("failed wrap-up call after file delivery falls back to a plain closing call", async () => {
  // Regression: file generation succeeded (73s), then Arena returned 403 on
  // the tool-continuation call and the whole turn was marked Failed even
  // though index.html was already in the Files panel.
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  await turn(
    {
      model: "mock",
      max_tokens: 16000,
      messages: [{ role: "user", content: "Make me a saas" }],
    },
    [fileTool],
    async (payload) => {
      attempts++;
      if (attempts === 1)
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({ name: "index.html", content: "<h1>Hi</h1>" }),
              },
            },
          ],
        };
      if (attempts === 2) {
        assert.ok(payload.messages.some((m) => m.role === "tool"));
        throw Object.assign(Error("Arena denied access (403)"), { status: 403 });
      }
      // Plain fallback: no tools, no tool history, brief closing only.
      assert.equal(payload.tools, undefined);
      assert.ok(!payload.messages.some((m) => m.role === "tool"));
      assert.match(payload.messages.at(-1).content, /confirming it is ready in the Files panel/);
      return { content: "Your SaaS page is ready — index.html is in the Files panel." };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3);
  assert.ok(events.some((event) => event.delta === "Files panel: index.html\n\n"));
  assert.ok(events.some((event) => event.delta === "Your SaaS page is ready — index.html is in the Files panel."));
});
test("failed wrap-up after delivery still closes gracefully when the plain call also fails", async () => {
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  await turn(
    {
      model: "mock",
      max_tokens: 16000,
      messages: [{ role: "user", content: "Make me a saas" }],
    },
    [fileTool],
    async () => {
      attempts++;
      if (attempts === 1)
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({ name: "index.html", content: "<h1>Hi</h1>" }),
              },
            },
          ],
        };
      throw Object.assign(Error("Arena denied access (403)"), { status: 403 });
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3);
  assert.ok(events.some((event) => event.delta === "Done — index.html ready in the Files panel."));
});
test("zip delivered under a mismatched intent still closes gracefully when wrap-up fails", async () => {
  // Regression (reported zip screenshot): "build a landing page and give
  // me a zip file" intents create_file, but the model correctly calls
  // create_zip. Delivery used to require tool name === intent, so the
  // delivered ZIP did not count and a long wrap-up timeout failed the
  // whole turn despite Nexus-files.zip being in the Files panel.
  let attempts = 0;
  const events = [];
  const zipTool = tool(
    "create_zip",
    "Create a ZIP",
    { files: { type: "array", items: { type: "object" } } },
    ["files"],
    () => ({ name: "Nexus-files.zip", downloaded: true }),
  );
  await turn(
    {
      model: "mock",
      max_tokens: 16000,
      messages: [
        {
          role: "user",
          content: "Build a landing page and give me a zip file",
        },
      ],
    },
    [zipTool],
    async () => {
      attempts++;
      if (attempts === 1)
        return {
          tool_calls: [
            {
              id: "zip",
              function: {
                name: "create_zip",
                arguments: JSON.stringify({
                  files: [{ name: "index.html", content: "<h1>Hi</h1>" }],
                }),
              },
            },
          ],
        };
      throw Object.assign(Error("Arena timed out"), { status: 403 });
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3);
  assert.ok(events.some((event) => event.delta === "Files panel: Nexus-files.zip\n\n"));
  assert.ok(
    events.some(
      (event) => event.delta === "Done — Nexus-files.zip ready in the Files panel.",
    ),
  );
});
test("output truncation on a plain chat retries once at the cap", async () => {
  // Regression: a long plain-text answer (game written as chat) truncated
  // at the chat budget and failed outright because the truncation retry
  // only applied to file tasks. Arena's 4000-token cap is hard, so the
  // retry cannot raise the budget — it asks for a concise finish instead
  // (streamed truncations continue; see the next test).
  let attempts = 0;
  const events = [];
  await turn(
    {
      model: "mock",
      max_tokens: 4000,
      messages: [{ role: "user", content: "Write a long essay about ocean tides" }],
    },
    [],
    async (payload) => {
      attempts++;
      if (attempts === 1)
        throw Object.assign(Error("truncated"), { code: "OUTPUT_TRUNCATED", safe: true });
      assert.equal(payload.max_tokens, 4000);
      assert.match(payload.messages.at(-1).content, /more concise answer/);
      return { content: "A concise complete essay." };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 2);
  assert.ok(events.some((event) => event.delta === "A concise complete essay."));
});
test("streamed truncation continues from the stopping point, still at the cap", async () => {
  // Arena caps one response at 4000 tokens. When a plain answer is cut
  // there after part already streamed, raising the budget is impossible;
  // turn() must continue in a fresh response from the exact stopping
  // point so the streamed parts append into one complete answer.
  let attempts = 0;
  const events = [];
  await turn(
    {
      model: "mock",
      max_tokens: 16000,
      messages: [{ role: "user", content: "Write a long essay about ocean tides" }],
    },
    [],
    async (payload, emit) => {
      attempts++;
      assert.equal(payload.max_tokens, 4000);
      if (attempts === 1) {
        emit({ delta: "Part one. " });
        throw Object.assign(Error("truncated"), {
          code: "OUTPUT_TRUNCATED",
          safe: true,
          partialContent: "Part one. ",
          partialToolCall: false,
        });
      }
      assert.equal(payload.messages.at(-2).role, "assistant");
      assert.equal(payload.messages.at(-2).content, "Part one. ");
      assert.match(
        payload.messages.at(-1).content,
        /Continue exactly where your previous response stopped/,
      );
      return { content: "Part two." };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 2);
  assert.ok(events.some((event) => event.delta === "Part one. "));
  assert.ok(events.some((event) => event.delta === "Part two."));
});
test("saas requests are file tasks with one compact retry after truncation", async () => {
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  const result = await turn(
    {
      model: "mock",
      messages: [{ role: "user", content: "Make me a simple saas" }],
    },
    [fileTool],
    async (payload) => {
      attempts++;
      assert.match(payload.messages[0].content, /self-contained index\.html/);
      if (attempts === 1)
        throw Object.assign(Error("truncated"), {
          code: "OUTPUT_TRUNCATED",
          safe: true,
        });
      if (attempts === 2) {
        assert.match(payload.messages.at(-1).content, /reached the output limit/);
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({
                  name: "index.html",
                  content: "<h1>Simple SaaS</h1>",
                }),
              },
            },
          ],
        };
      }
      return { content: "Created index.html" };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3);
  assert.ok(events.some((event) => event.delta === "Files panel: index.html\n\n"));
  assert.ok(events.some((event) => event.delta === "Created index.html"));
  assert.equal(result, undefined);
});
test("streamed tool fragments feed the following model request", async (t) => {
  let n = 0;
  const args = [];
  t.mock.method(globalThis, "fetch", async (url, o) => {
    const p = JSON.parse(o.body);
    if (n++) {
      assert.equal(p.messages.at(-1).content, '"yes"');
      return Response.json({ choices: [{ message: { content: "finished" } }] });
    }
    const chunks = ['{"x":', '"yes"}'].map(
      (str, i) =>
        "data: " +
        JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: i ? "" : "id",
                    function: { name: i ? "" : "echo", arguments: str },
                  },
                ],
              },
            },
          ],
        }) +
        "\n",
    );
    return new Response(chunks.join("") + "data: [DONE]\n");
  });
  await turn(
    { messages: [] },
    [tool("echo", "test", { x: string() }, ["x"], (a) => a.x)],
    (p, e) => complete({}, p, e),
    (e) => args.push(e),
  );
  assert.deepEqual(args, [
    { step: "echo", progress: { tool: "echo", phase: "started" } },
    { progress: { tool: "echo", phase: "completed", detail: "Done." } },
    { delta: "finished" },
  ]);
});
test("tool failures close their live progress step", async () => {
  const events = [];
  let calls = 0;
  await turn(
    { model: "mock", messages: [{ role: "user", content: "hello" }] },
    [tool("echo", "test", { x: string() }, ["x"], () => { throw Error("private detail"); })],
    async () => calls++ === 0 ? call({ x: "ok" }) : { content: "done" },
    (event) => events.push(event),
  );
  assert.ok(events.some((event) => event.progress?.phase === "started"));
  assert.ok(events.some((event) => event.progress?.phase === "failed"));
  const failed = events.find((event) => event.progress?.phase === "failed");
  assert.equal(failed.progress.detail, "This step didn't complete.");
  assert.ok(events.every((event) => !JSON.stringify(event).includes("private detail")));
});
test("completed progress carries the outcome; safe failures carry their message", async () => {
  const events = [];
  let rounds = 0;
  await turn(
    {
      model: "mock",
      messages: [{ role: "user", content: "Make a zip" }],
    },
    [
      tool(
        "create_zip",
        "Create a ZIP",
        { files: { type: "array", items: { type: "object" } } },
        ["files"],
        () => ({ name: "Nexus-files.zip", files: 3, bytes: 2048, downloaded: true }),
      ),
      tool("fetch_url", "Fetch", { url: string() }, ["url"], () => {
        throw Object.assign(Error("Download has reached the 5 MB limit."), { safe: true });
      }),
    ],
    async (payload) => {
      rounds++;
      if (payload.messages.at(-1).role === "tool") return { content: "done" };
      return {
        content: "",
        tool_calls: [
          {
            id: "zip",
            function: {
              name: "create_zip",
              arguments: JSON.stringify({ files: [{ name: "a.txt" }] }),
            },
          },
          {
            id: "fetch",
            function: {
              name: "fetch_url",
              arguments: JSON.stringify({ url: "https://example.com/big" }),
            },
          },
        ],
      };
    },
    (event) => events.push(event),
  );
  assert.equal(rounds, 2);
  const completed = events.find(
    (e) => e.progress?.phase === "completed" && e.progress.tool === "create_zip",
  );
  assert.equal(
    completed.progress.detail,
    "Built Nexus-files.zip with 3 files (2 KB).",
  );
  const failed = events.find(
    (e) => e.progress?.phase === "failed" && e.progress.tool === "fetch_url",
  );
  assert.equal(failed.progress.detail, "Download has reached the 5 MB limit.");
  assert.doesNotMatch(JSON.stringify(events), /SECRET|a\.txt.*content/i);
});
test("plain chat fallback", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, o) =>
    JSON.parse(o.body).tools
      ? new Response("", { status: 400 })
      : Response.json({ choices: [{ message: { content: "ok" } }] }),
  );
  assert.equal(
    (
      await complete(
        {},
        { tools: [{}], messages: [{ content: "test" }] },
        () => {},
      )
    ).content,
    "ok",
  );
});
test("usage negotiation and multi-round sum", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (_, o) => {
    seen.push(JSON.parse(o.body));
    return seen.length === 1
      ? new Response("", { status: 422 })
      : Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  await complete({}, {}, () => {});
  assert.equal(seen[0].stream_options.include_usage, true);
  assert.equal(seen[1].stream_options, undefined);
  let i = 0;
  const total = await turn(
    { messages: [] },
    [],
    async () => ({
      ...(i++ ? { content: "done" } : call({})),
      usage: { total_tokens: 4 },
    }),
    () => {},
  );
  assert.equal(total.total_tokens, 8);
});
test("cap prompts final answer without tools", async () => {
  let count = 0;
  const result = await turn(
    { messages: [] },
    [tool("echo", "test", {}, [], () => ++count)],
    async (p) =>
      p.tools ? call({}) : { content: "finished", usage: { total_tokens: 7 } },
    () => {},
  );
  assert.equal(count, 8);
  assert.equal(result.total_tokens, 7);
});
test("a context overflow is classified, carries its enum, and is never quoted back", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        'data: {"error":{"message":"This model\'s maximum context length is 128000 tokens, but your messages resulted in 131072 tokens.","code":"context_length_exceeded"}}\n',
      ),
  );
  await assert.rejects(complete({}, {}, () => {}), (error) => {
    assert.equal(error.code, "CONTEXT_OVERFLOW");
    assert.equal(error.safe, true);
    assert.match(error.message, /longer than the model can read/);
    // the provider's sentence is in the log, not in the sentence a user reads
    assert.doesNotMatch(error.message, /131072/);
    return true;
  });
  // The enum rides on the error so the route's single chat_failure line can
  // name it; the provider's sentence never leaves core.mjs.
  await assert.rejects(complete({}, {}, () => {}), (error) => {
    assert.equal(error.providerCode, "context_length_exceeded");
    assert.doesNotMatch(error.message, /context_length_exceeded|131072/);
    return true;
  });
});

test("an unavailable model is named as such and not mistaken for a transient blip", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response('data: {"error":{"message":"model_not_found: this key has no access to that model","status":404}}\n'),
  );
  await assert.rejects(complete({}, {}, () => {}), (error) => {
    assert.equal(error.code, "MODEL_ACCESS");
    assert.equal(error.status, 404);
    assert.match(error.message, /not available to this deployment's key/);
    assert.doesNotMatch(error.message, /model_not_found/);
    return true;
  });
  // and it is not retried: repeating an access refusal wastes the turn
  let attempts = 0;
  await assert.rejects(
    turn(
      { model: "mock", messages: [{ role: "user", content: "hello" }] },
      [],
      async () => {
        attempts++;
        throw Object.assign(Error("no access"), { code: "MODEL_ACCESS", safe: true, status: 404 });
      },
      () => {},
    ),
  );
  assert.equal(attempts, 1);
});

test("an over-long chat is retried once with its oldest turns dropped", async () => {
  const history = [];
  for (let i = 0; i < 6; i++) {
    history.push({ role: "user", content: "question " + i });
    history.push({ role: "assistant", content: "answer " + i });
  }
  history.push({ role: "user", content: "the heavy one" });
  let attempts = 0;
  let retried;
  let text = "";
  await turn(
    { model: "mock", messages: history },
    [],
    async (payload) => {
      attempts++;
      if (attempts === 1)
        throw Object.assign(Error("too long"), { code: "CONTEXT_OVERFLOW", safe: true, status: 413 });
      retried = payload.messages;
      return { content: "answered after trimming" };
    },
    (event) => (text += event.delta || ""),
  );
  assert.equal(attempts, 2);
  assert.equal(text, "answered after trimming");
  assert.equal(retried[0].role, "system", "the system prompt survives");
  assert.equal(retried.at(-1).role, "system", "the model is told what was dropped");
  assert.match(retried.at(-1).content, /oldest turns of this chat were dropped/);
  const users = retried.filter((m) => m.role === "user").map((m) => m.content);
  assert.ok(users.length < 7, "older turns really went away");
  assert.equal(users.at(-1), "the heavy one", "the current request is always kept");
  assert.ok(!retried.some((m) => m.role === "tool" && retried.indexOf(m) > 0 && retried[retried.indexOf(m) - 1].role === "system"),
    "a tool result is never orphaned from its call");
});

test("trimHistory drops whole turns and keeps tool pairs together", () => {
  const messages = [
    { role: "system", content: "rules" },
    { role: "user", content: "u1" },
    { role: "assistant", content: null, tool_calls: [{ id: "a" }] },
    { role: "tool", content: "result" },
    { role: "assistant", content: "done" },
    { role: "user", content: "u2" },
    { role: "assistant", content: "done2" },
    { role: "user", content: "u3" },
  ];
  const trimmed = trimHistory(messages);
  assert.equal(trimmed[0].content, "rules");
  assert.equal(trimmed.at(-1).content, "u3");
  assert.ok(trimmed.length < messages.length);
  // every tool message still follows the assistant call it answers
  trimmed.forEach((message, index) => {
    if (message.role === "tool") assert.equal(trimmed[index - 1].role, "assistant");
  });
  // a single turn cannot be trimmed
  assert.equal(trimHistory([{ role: "system", content: "r" }, { role: "user", content: "only" }]), null);
});
test("a file task that dies after its opening sentence is retried, not abandoned", async () => {
  // The reported "Make me in html" turn: a sentence of narration streamed, then
  // the provider errored while producing the one huge create_file call, and the
  // turn died with that sentence sitting under an error banner.
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  await turn(
    { model: "mock", messages: [{ role: "user", content: "Make me in html" }], [LIVE]: true },
    [fileTool],
    async (payload, send) => {
      attempts++;
      if (attempts === 1) {
        assert.match(payload.messages[0].content, /self-contained index\.html/);
        send({ delta: "I'll build a playable first part, Scenes 1-2, as one offline HTML file." });
        throw Object.assign(Error("died"), { code: "PROVIDER_STREAM_ERROR", safe: true });
      }
      if (payload.messages.at(-1).role === "tool") return { content: "Created index.html" };
      assert.match(payload.messages.at(-1).content, /shorter, complete file/);
      assert.match(payload.messages.at(-1).content, /Do not repeat the sentence/);
      return {
        tool_calls: [
          {
            id: "file",
            function: {
              name: "create_file",
              arguments: JSON.stringify({ name: "index.html", content: "<h1>hi</h1>" }),
            },
          },
        ],
      };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3, "the retry produced the file, then one closing answer");
  assert.ok(
    events.some((event) => /too large for one response — retrying/.test(event.notice || "")),
    "the retry announces itself instead of looking like a hang",
  );
});

test("a long answer that already streamed is never retried after a provider error", async () => {
  let attempts = 0;
  await assert.rejects(
    turn(
      { model: "mock", messages: [{ role: "user", content: "tell me a long story" }] },
      [tool("echo", "test", { x: string() }, ["x"], () => true)],
      async (payload, send) => {
        attempts++;
        // 2 500 characters already reached the user: retrying would repeat them
        send({ delta: "x".repeat(2500) });
        throw Object.assign(Error("died"), { code: "PROVIDER_STREAM_ERROR", safe: true });
      },
      () => {},
    ),
  );
  assert.equal(attempts, 1);
});

test("a dead file task says the file was too large, not 'send a smaller request'", async () => {
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name }),
  );
  let attempts = 0;
  await assert.rejects(
    turn(
      { model: "mock", messages: [{ role: "user", content: "Make me in html" }] },
      [fileTool],
      async () => {
        attempts++;
        throw Object.assign(Error("died"), { code: "PROVIDER_STREAM_ERROR", safe: true });
      },
      () => {},
    ),
    (error) => {
      assert.match(error.message, /stopped while the file was being produced/);
      assert.match(error.message, /one part \(a scene\) at a time/);
      assert.equal(error.safe, true);
      return true;
    },
  );
  assert.equal(attempts, 2, "it retried once before giving up");
});
test("a file task shows its narration while the file is still being produced", async () => {
  const seen = [];
  let atNarration = false;
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  await turn(
    { model: "mock", messages: [{ role: "user", content: "Make me in html" }], [LIVE]: true },
    [fileTool],
    async (payload, send) => {
      if (payload.messages.at(-1).role === "tool") return { content: "Created index.html" };
      send({ delta: "I'll build a playable first part." });
      atNarration = seen.some(
        (event) => typeof event.delta === "string" && /playable first part/.test(event.delta),
      );
      return {
        tool_calls: [
          {
            id: "file",
            function: {
              name: "create_file",
              arguments: JSON.stringify({ name: "index.html", content: "<h1>hi</h1>" }),
            },
          },
        ],
      };
    },
    (event) => seen.push(event),
  );
  assert.equal(
    atNarration,
    true,
    "the sentence reaches the user before the tool call exists",
  );
});
test("a cut file is retried at a bigger budget before anything is made smaller", async () => {
  // Chatbox finishes the same heavy task in one response, so the 4000-token
  // ceiling is Nexus's clamp, not a wall. The first reaction to a cut tool call
  // is now one probe for a bigger budget; if the provider grants it, the file
  // lands whole and the "smaller or simpler version" advice never appears.
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  await turn(
    {
      model: "mock",
      max_tokens: 4000,
      messages: [{ role: "user", content: "Build me a full game in html" }],
    },
    [fileTool],
    async (payload) => {
      attempts++;
      if (attempts === 1) {
        assert.equal(payload.max_tokens, 4000);
        throw Object.assign(Error("truncated"), {
          code: "OUTPUT_TRUNCATED",
          safe: true,
          partialToolCall: true,
        });
      }
      if (attempts === 2) {
        assert.equal(payload.max_tokens, 8000);
        assert.doesNotMatch(
          payload.messages.map((m) => String(m.content)).join("\n"),
          /reached the output limit/,
        );
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({
                  name: "game.html",
                  content: "<html><body>full game</body></html>",
                }),
              },
            },
          ],
        };
      }
      return { content: "Here is the complete game." };
    },
    (event) => events.push(event),
  );
  assert.equal(attempts, 3);
  assert.ok(
    events.some((e) => e.notice && e.notice.includes("8000-token budget")),
    "the bigger-budget retry is announced, not silent",
  );
  assert.ok(events.some((e) => e.delta === "Files panel: game.html\n\n"));
  assert.ok(events.some((e) => e.delta === "Here is the complete game."));
});

test("when the provider refuses a bigger budget, its own cap is obeyed", async () => {
  let attempts = 0;
  const events = [];
  const fileTool = tool(
    "create_file",
    "Create a file",
    { name: string(), content: string() },
    ["name", "content"],
    ({ name }) => ({ name, downloaded: true }),
  );
  await turn(
    {
      model: "mock",
      max_tokens: 4000,
      messages: [{ role: "user", content: "Build me a full game in html" }],
    },
    [fileTool],
    async (payload) => {
      attempts++;
      if (attempts === 1) {
        assert.equal(payload.max_tokens, 4000);
        throw Object.assign(Error("truncated"), {
          code: "OUTPUT_TRUNCATED",
          safe: true,
          partialToolCall: true,
        });
      }
      if (attempts === 2) {
        assert.equal(payload.max_tokens, 8000);
        throw Object.assign(
          Error("max_tokens is too large: at most 4000"),
          {
            code: "OUTPUT_BUDGET",
            safe: true,
            field: "max_tokens",
            cap: 4000,
          },
        );
      }
      if (attempts === 3) {
        assert.equal(payload.max_tokens, 4000, "the provider's cap wins");
        assert.match(
          payload.messages.at(-1).content,
          /Output limit: 4000 tokens/,
          "the model is told the real cap instead of chasing a bigger budget",
        );
        return {
          tool_calls: [
            {
              id: "file",
              function: {
                name: "create_file",
                arguments: JSON.stringify({ name: "game.html", content: "<p>ok</p>" }),
              },
            },
          ],
        };
      }
      return { content: "Compact version ready." };
    },
    (event) => events.push(event),
  );
  assert.ok(events.some((e) => e.delta === "Files panel: game.html\n\n"));
  assert.equal(attempts, 4);
});
