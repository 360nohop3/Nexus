import test from "node:test";
import assert from "node:assert/strict";
import { ActivityTimeline, activityLabel } from "../public/chat-progress.mjs";

test("tool progress labels are friendly and never echo unknown tool text", () => {
  assert.equal(activityLabel("web_search"), "Searching the web");
  assert.equal(activityLabel("create_file"), "Creating a downloadable file");
  assert.equal(activityLabel("private prompt text"), "Working on your request");
});

test("activity timeline publishes active and completed steps with elapsed time", () => {
  let now = 100;
  const snapshots = [];
  const timeline = new ActivityTimeline((steps) => snapshots.push(steps), () => now);

  timeline.start("Preparing your request", "Checking attachments.");
  now = 145;
  timeline.start("Searching the web", "Running this action…");
  now = 205;
  timeline.finish("Complete");

  assert.deepEqual(timeline.snapshot(), [
    { name: "Preparing your request", time: 100, detail: "Complete", duration: 45 },
    { name: "Searching the web", time: 145, detail: "Complete", duration: 60 },
  ]);
  assert.equal(snapshots.length, 4);
  assert.equal(snapshots[1][0].duration, 45);
  assert.equal(snapshots.at(-1)[1].duration, 60);
});
