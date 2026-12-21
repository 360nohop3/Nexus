import test from "node:test";
import assert from "node:assert/strict";
import { consumeNdjson } from "../public/chat-stream.mjs";

function stream(chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
}

test("NDJSON consumes completion when the last event has no newline", async () => {
  const seen = [];
  const result = await consumeNdjson(
    stream(['{"delta":"A sample page"}\n', '{"done":true,"model":"test"}']),
    (event) => seen.push(event),
  );
  assert.equal(seen.length, 2);
  assert.equal(result.done, true);
});

test("NDJSON handles JSON split across transport chunks", async () => {
  const seen = [];
  await consumeNdjson(
    stream(['{"del', 'ta":"hello"}\n{"done":true}\n']),
    (event) => seen.push(event),
  );
  assert.equal(seen[0].delta, "hello");
  assert.equal(seen[1].done, true);
});

test("NDJSON rejects EOF without a done event", async () => {
  await assert.rejects(
    consumeNdjson(stream(['{"delta":"partial"}\n']), () => {}),
    /ended before completion/,
  );
});

test("NDJSON reports malformed events without throwing a raw parser error", async () => {
  await assert.rejects(
    consumeNdjson(stream(["not json\n"]), () => {}),
    /invalid event/,
  );
});
