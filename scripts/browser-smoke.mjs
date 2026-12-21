// Set PLAYWRIGHT_MODULE and CHROMIUM_PATH for an externally installed browser.
import assert from "node:assert/strict";
import { makeZip } from "../src/lib/sections.mjs";
import { unzipSync } from "fflate";
import { turn } from "../src/lib/core.mjs";
import { registry } from "../src/lib/tools.mjs";
import { previousFiles } from "../src/lib/artifacts.mjs";
import { resolve } from "node:path";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright-core"
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--disable-gpu"],
});
const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
p.setDefaultTimeout(7000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTpQAAAAASUVORK5CYII=";
const csv = Buffer.from("x,y\n1,2").toString("base64");
delete process.env.FAL_KEY;
process.env.OPENAI_API_KEY = "fixture";
globalThis.fetch = async (url) => {
  assert.equal(url, "https://api.openai.com/v1/images/generations");
  return Response.json({ data: [{ b64_json: png }] });
};
let sent;
try {
  await p.route("**/*", async (r) => {
    const u = new URL(r.request().url()),
      path = u.pathname;
    if (u.origin !== "http://localhost") return r.abort();
    if (path === "/api/guest/chat") {
      sent = r.request().postDataJSON();
      const events = [];
      const q = sent.messages.at(-1).content;
      if (q === "plot")
        events.push(
          { artifact: { name: "chart.png", data: png } },
          { artifact: { name: "data.csv", data: csv } },
        );
      await turn(
        { messages: sent.messages, model: "mock" },
        registry(q),
        async (payload) => {
          if (payload.messages.at(-1).role === "tool")
            return { content: "Verified response." };
          if (q.startsWith("generate"))
            return {
              tool_calls: [
                {
                  id: "x",
                  function: {
                    name: "generate_image",
                    arguments: JSON.stringify({ prompt: "red fox in snow" }),
                  },
                },
              ],
            };
          if (!q.startsWith("make me") && !q.startsWith("put that"))
            return { content: "Verified response." };
          const files = q.startsWith("put that")
            ? ["chart.png", "data.csv"].map((name) => ({ name, source: name }))
            : ["index.html", "style.css"].map((name) => ({
                name,
                content: "test",
              }));
          return {
            tool_calls: [
              {
                id: "x",
                function: {
                  name: "create_zip",
                  arguments: JSON.stringify({ files }),
                },
              },
            ],
          };
        },
        (e) => events.push(e),
        previousFiles(sent.outputs),
      );
      return r.fulfill({
        contentType: "application/x-ndjson",
        body: [...events, { done: true }]
          .map((x) => JSON.stringify(x) + "\n")
          .join(""),
      });
    }
    if (path.startsWith("/api/"))
      return r.fulfill({
        json: {
          models: ["mock"],
          auto: "mock",
          keys: [],
          capabilities: {
            image: "OpenAI",
            zip: true,
            fileTools: true,
            python: "full",
            toolMode: "unknown",
          },
        },
      });
    try {
      await r.fulfill({
        path: resolve(
          "public",
          path === "/" ? "workspace.html" : path.slice(1),
        ),
      });
    } catch {
      await r.abort();
    }
  });
  await p.goto("http://localhost/");
  await p.getByText("Arena connected").first().waitFor({ state: "attached" });
  const input = p.locator("textarea").last();
  const start = Date.now();
  await input.fill("make me a zip with an index.html and a style.css");
  await input.press("Enter");
  const download = p.locator("#nexus-results a");
  await download.waitFor();
  const bytes = await download.evaluate(async (a) =>
    Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer())),
  );
  assert.deepEqual(Object.keys(unzipSync(new Uint8Array(bytes))), [
    "index.html",
    "style.css",
  ]);
  assert(Date.now() - start < 10000);
  console.log(
    "S1 Chromium composer to actual downloadable ZIP:",
    Date.now() - start,
    "ms",
  );
  const archive = makeZip([
    { name: "README.md", content: "notes" },
    { name: "lib/app.py", content: "print(54321)" },
  ]);
  await p.evaluate(
    async (bytes) => {
      const f = new File([new Uint8Array(bytes)], "project.zip");
      const result = await window.nexusFiles(
        [{ name: f.name, id: 1, size: f.size }],
        async () => f,
        "review this",
      );
      if (!result[0].text.includes("notes")) throw Error("Missing README");
      const messages = [{ role: "user", content: "review this" }];
      const out = await window.nexusChat("1", () => {}, {
        messages,
        model: "mock",
      });
      await window.nexusFiles([], async () => {}, "open app.py");
      await window.nexusChat("2", () => {}, {
        messages: [
          ...messages,
          { role: "assistant", content: out.text },
          { role: "user", content: "open app.py" },
        ],
        model: "mock",
      });
    },
    [...archive],
  );
  assert(sent.messages.some((m) => m.content.includes("print(54321)")));
  console.log("S3–4 browser retained archive without reattachment");
  const second = await p.evaluate(async () => {
    const messages = [{ role: "user", content: "plot" }];
    const first = await window.nexusChat("3", () => {}, {
      messages,
      model: "mock",
    });
    await window.nexusChat("4", () => {}, {
      messages: [
        ...messages,
        { role: "assistant", content: first.text },
        { role: "user", content: "put that chart and the data CSV in a zip" },
      ],
      model: "mock",
    });
    const link = Array.from(document.querySelectorAll("#nexus-results a")).at(
      -1,
    );
    return [...new Uint8Array(await (await fetch(link.href)).arrayBuffer())];
  });
  const entries = unzipSync(new Uint8Array(second));
  assert.equal(Buffer.from(entries["chart.png"]).toString("base64"), png);
  assert.equal(Buffer.from(entries["data.csv"]).toString("base64"), csv);
  console.log("S2 browser ZIP preserved prior artifact bytes");
  const reply = await p.evaluate(() =>
    window.nexusChat("5", () => {}, {
      model: "mock",
      messages: [
        { role: "user", content: "generate an image of a red fox in snow" },
      ],
    }),
  );
  assert.match(reply.text, /Files panel/);
  await p
    .locator('img[alt="Generated image.png"]')
    .evaluate((img) => img.decode());
  console.log("S6 mocked OpenAI PNG decoded in Files");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator("#nexus-results summary").click();
  await p.getByText("OpenAI", { exact: true }).first().waitFor();
  const box = await p.locator("#nexus-results").boundingBox();
  assert(box.x >= 0 && box.x + box.width <= 390);
  await p.getByLabel("Close files").click();
  if (await p.locator(".scrim").first().isVisible())
    await p
      .locator(".scrim")
      .first()
      .click({ position: { x: 375, y: 380 } });
  await p.locator("#nexus-files-toggle").click();
  assert(await download.first().isVisible());
  console.log("Mobile Files, reopen and capabilities passed");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
