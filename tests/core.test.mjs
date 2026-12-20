import test from "node:test";
import assert from "node:assert/strict";
import { turn, tool, string, complete } from "../src/lib/core.mjs";
const call = (args) => ({
  tool_calls: [
    { id: "a", function: { name: "echo", arguments: JSON.stringify(args) } },
  ],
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
  assert.deepEqual(args, [{ step: "echo" }, { delta: "finished" }]);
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
