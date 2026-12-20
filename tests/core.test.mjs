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
