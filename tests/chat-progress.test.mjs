import test from "node:test";
import assert from "node:assert/strict";
import {
  ActivityTimeline,
  activityLabel,
  groupLabel,
  kindForTool,
} from "../public/chat-progress.mjs";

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

test("tool kinds group labels for counted progress rows", () => {
  assert.equal(kindForTool("run_code"), "command");
  assert.equal(kindForTool("web_search"), "search");
  assert.equal(kindForTool("fetch_url"), "read");
  assert.equal(kindForTool("fetch_file"), "read");
  assert.equal(kindForTool("create_file"), "file");
  assert.equal(kindForTool("generate_image"), "media");
  assert.equal(kindForTool("private prompt text"), undefined);
  assert.equal(groupLabel("command", 3), "Ran commands 3");
  assert.equal(groupLabel("read", 2), "Explored reads 2");
  assert.equal(groupLabel("unknown", 2), null);
});

test("consecutive same-kind steps collapse into one counted group", () => {
  let now = 100;
  const timeline = new ActivityTimeline(() => {}, () => now);
  timeline.start("Running Python code", "6 lines of Python", now, "command");
  now = 160;
  timeline.start("Running Python code", "3 lines of Python", now, "command");
  now = 220;
  timeline.start("Running Python code", "4 lines of Python", now, "command");
  now = 300;
  timeline.finish("Complete");

  const [group] = timeline.snapshot();
  assert.equal(group.name, "Ran commands 3");
  assert.equal(group.count, 3);
  assert.equal(group.duration, 200);
  assert.match(group.detail, /6 lines of Python \(60 ms\)/);
  assert.match(group.detail, /4 lines of Python \(80 ms\)/);
});

test("an active group has no duration yet and kinds do not merge across other steps", () => {
  let now = 0;
  const timeline = new ActivityTimeline(() => {}, () => now);
  timeline.start("Running Python code", "first", now, "command");
  now = 50;
  timeline.start("Running Python code", "second", now, "command");
  let steps = timeline.snapshot();
  assert.equal(steps[0].name, "Ran commands 2");
  assert.equal("duration" in steps[0], false);

  now = 80;
  timeline.start("Searching the web", "query", now, "search");
  now = 90;
  timeline.start("Running Python code", "third", now, "command");
  steps = timeline.snapshot();
  assert.deepEqual(
    steps.map((s) => s.name),
    ["Ran commands 2", "Searching the web", "Running Python code"],
  );
});
