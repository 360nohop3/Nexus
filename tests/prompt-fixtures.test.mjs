import test from "node:test";
import assert from "node:assert/strict";

// A3: the prompt surfaces are checked without a model, a key or a deployment.
// This is the same runner `npm run eval:dry` uses, so CI and the CLI cannot
// disagree about whether the prompt is healthy.

const { checkPrompts } = await import("../evals/prompt-fixtures.mjs");

test("every prompt fixture passes", () => {
  const results = checkPrompts();
  const failed = results.filter((result) => !result.ok);
  assert.deepEqual(failed.map((result) => `${result.name}: ${result.detail}`), [], "prompt fixtures failed");
  assert.ok(results.length >= 8, "the fixture list shrank");
});
