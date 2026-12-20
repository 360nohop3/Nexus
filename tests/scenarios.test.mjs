import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { turn } from "../src/lib/core.mjs";
import { registry } from "../src/lib/tools.mjs";
import { observe, capabilities } from "../src/lib/capabilities.mjs";
import { prompt } from "../src/lib/prompt.mjs";
import { previousFiles } from "../src/lib/artifacts.mjs";
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTpQAAAAASUVORK5CYII=";
const files = [
  { name: "index.html", content: "<h1>Hello</h1>" },
  { name: "style.css", content: "body{}" },
];
async function ask(q, name, args, mode = "native", prior = [], nudge = false) {
  observe(mode, mode);
  const events = [];
  let rounds = 0;
  await turn(
    { model: mode, messages: [{ role: "user", content: q }] },
    registry(q),
    async (p) => {
      const compat = mode === "emulated";
      assert.equal(!!p.tools, !compat);
      assert.equal(p.messages[0].content.includes("```nexus-tool"), compat);
      if (nudge && rounds++ === 0) return { content: "I can help." };
      if (
        p.messages.at(-1).role === "tool" ||
        p.messages.at(-1).content.startsWith("Tool result")
      )
        return { content: "Ready." };
      if (nudge && !compat) assert.equal(p.tool_choice.function.name, name);
      return compat
        ? {
            content:
              "```nexus-tool\n" +
              JSON.stringify({ name, arguments: args }) +
              "\n```",
          }
        : {
            tool_calls: [
              {
                id: "tool",
                type: "function",
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          };
    },
    (e) => events.push(e),
    previousFiles(prior),
  );
  return {
    file: events.find((e) => e.artifact)?.artifact,
    text: events.map((e) => e.delta).join(""),
  };
}
for (const mode of ["native", "emulated"]) {
  test("S1/S8/S9 zip " + mode, async () => {
    const start = Date.now();
    const r = await ask(
      "make me a zip with an index.html and a style.css",
      "create_zip",
      { files },
      mode,
      [],
      true,
    );
    assert.match(r.text, /Files panel: Nexus-files.zip/);
    assert(!r.text.includes("I can help"));
    assert.deepEqual(
      Object.keys(unzipSync(Buffer.from(r.file.data, "base64"))),
      files.map((f) => f.name),
    );
    assert(Date.now() - start < 10000);
  });
  test("S6/S8/S9 image " + mode, async (t) => {
    delete process.env.FAL_KEY;
    process.env.OPENAI_API_KEY = "fixture-not-a-real-key";
    t.after(() => delete process.env.OPENAI_API_KEY);
    t.mock.method(globalThis, "fetch", async (url) => {
      assert.equal(url, "https://api.openai.com/v1/images/generations");
      return Response.json({ data: [{ b64_json: png }] });
    });
    const r = await ask(
      "generate an image of a red fox in snow",
      "generate_image",
      { prompt: "red fox in snow" },
      mode,
    );
    assert.equal(r.file.data, png);
    assert.match(r.text, /Files panel/);
    assert(!JSON.stringify(capabilities(mode, "full")).includes("fixture"));
    assert(!prompt(registry("")).includes("no image provider configured"));
  });
}
test("S2 zip previous PNG and CSV byte for byte", async () => {
  const prior = [
    { name: "chart.png", data: png },
    { name: "data.csv", data: Buffer.from("a,b\n0,1").toString("base64") },
  ];
  const r = await ask(
    "put that chart and the data CSV in a zip",
    "create_zip",
    { files: prior.map(({ name }) => ({ name, source: name })) },
    "native",
    prior,
  );
  const data = unzipSync(Buffer.from(r.file.data, "base64"));
  for (const f of prior)
    assert.equal(Buffer.from(data[f.name]).toString("base64"), f.data);
});
test("Python tool guidance reserves run_code for actual computation", () => {
  const instructions = prompt(registry(""));
  assert.match(instructions, /never use it to design a UI/i);
  assert.match(instructions, /answer with the design or source/i);
});

test("S7 missing keys and SVG follow-up", async () => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.FAL_KEY;
  assert.match(prompt(registry("")), /no image provider configured/);
  const first = await ask("generate an image of a red fox in snow");
  assert.match(first.text, /FAL_KEY or OPENAI_API_KEY.*SVG/);
  assert(!first.file);
  const next = await ask("create an SVG instead", "create_file", {
    name: "fox.svg",
    content: '<svg xmlns="http://www.w3.org/2000/svg"/>',
  });
  assert.equal(next.file.mime, "image/svg+xml");
});
