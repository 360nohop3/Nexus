import test from "node:test";
import assert from "node:assert/strict";
import { media, submit, poll, speak } from "../src/lib/media.mjs";
test("fal image/video, status, max duration and speech", async (t) => {
  process.env.FAL_KEY = "mock";
  process.env.OPENAI_API_KEY = "mock";
  const id = "123456789";
  t.mock.method(globalThis, "fetch", async (url) =>
    url.includes("speech")
      ? new Response("bytes")
      : Response.json({
          request_id: id,
          status: "COMPLETED",
          video: { url: "https://example.org/out.mp4" },
          images: [{ url: "https://example.org/out.png" }, { url: "https://example.org/out-2.png" }],
        }),
  );
  for (const kind of ["image", "video"]) {
    assert.equal((await submit(kind, { prompt: "test" }, () => {})).id, id);
    assert.equal((await poll(kind, id)).status, "COMPLETED");
  }
  assert.equal(
    media()[1].validate({ prompt: "x", duration_seconds: 11 }),
    false,
  );
  await speak({ text: "hi" }, (e) => assert.equal(e.artifact.kind, "audio"));
  await assert.rejects(poll("image", "../"), /Invalid/);
});
