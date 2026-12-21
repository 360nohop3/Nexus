import test from "node:test";
import assert from "node:assert/strict";
import {
  StatusFeed,
  formatElapsed,
  openingLine,
  statusLabel,
} from "../public/chat-status.mjs";

test("status labels are friendly and never echo unknown tool text", () => {
  assert.equal(statusLabel("web_search"), "Searching the web");
  assert.equal(statusLabel("create_file"), "Creating a downloadable file");
  assert.equal(statusLabel("commit_to_github"), "Committing to GitHub");
  assert.equal(statusLabel("create_github_repo"), "Creating a GitHub repo");
  assert.equal(statusLabel("deploy_to_vercel"), "Deploying to Vercel");
  assert.equal(statusLabel("private prompt text"), "Working on your request");
});

test("opening line names the first real action from prompt and attachments", () => {
  assert.match(
    openingLine({ prompt: "summarize this", hasZip: true }),
    /read the attached ZIP/i,
  );
  assert.match(
    openingLine({ prompt: "summarize this", attachments: 2 }),
    /check your attachments/i,
  );
  assert.match(openingLine({ prompt: "commit this to GitHub" }), /GitHub/);
  assert.match(openingLine({ prompt: "deploy this to Vercel" }), /Vercel/);
  assert.match(openingLine({ prompt: "what's the latest news on X" }), /search/i);
  assert.match(openingLine({ prompt: "build me a landing page" }), /build/i);
  assert.match(openingLine({ prompt: "hello" }), /step by step/);
});

test("elapsed formatting ticks seconds, then minutes, then hours", () => {
  assert.equal(formatElapsed(0), "0s");
  assert.equal(formatElapsed(999), "0s");
  assert.equal(formatElapsed(12_000), "12s");
  assert.equal(formatElapsed(64_000), "1m 04s");
  assert.equal(formatElapsed(3_661_000), "1h 01m");
  assert.equal(formatElapsed(-5), "0s");
});

test("feed posts opening, finished areas, and found/next updates in order", () => {
  let now = 1000;
  const feed = new StatusFeed(() => {}, () => now);
  feed.open("I'll build that for you step by step and post updates here.");
  feed.start("Preparing your request", "Checking chat context and attachments.");
  now = 1500;
  feed.finish("Request and attachments are ready to send.");
  feed.start("Waiting for the model", "Request sent to mock.");
  now = 4000;
  feed.start("Searching the web", "example query"); // auto-closes Waiting
  now = 4300;
  feed.finish("Found 5 results.");
  feed.start("Writing the response", "The model is composing its reply.");
  now = 9000;
  feed.finish("Response ready.");

  const items = feed.snapshot();
  assert.deepEqual(
    items.map((i) => i.type),
    ["opening", "work", "update", "work", "update", "work", "update", "work"],
  );
  assert.match(items[0].text, /I'll build that/);
  assert.equal(items[1].label, "Preparing your request");
  assert.equal(items[1].state, "done");
  assert.equal(items[1].durationMs, 500);
  assert.equal(
    items[2].text,
    "Request and attachments are ready to send. Next: Waiting for the model.",
  );
  assert.equal(items[5].label, "Searching the web");
  assert.equal(items[5].durationMs, 300);
  assert.equal(items[5].outcome, "Found 5 results.");
  assert.equal(items[6].text, "Found 5 results. Next: Writing the response.");
  assert.equal(items[7].outcome, "Response ready.");
});

test("a failed step is marked failed and its outcome leads the next update", () => {
  let now = 0;
  const feed = new StatusFeed(() => {}, () => now);
  feed.start("Reading a public webpage", "example.com/big");
  now = 200;
  feed.finish("Download has reached the 5 MB limit.", "failed");
  feed.start("Writing the response", "The model is composing its reply.");

  const items = feed.snapshot();
  assert.equal(items[0].state, "failed");
  assert.equal(
    items[1].text,
    "Download has reached the 5 MB limit. Next: Writing the response.",
  );
  assert.equal(items[2].state, "active");
});

test("Stop ends the active area and says so clearly", () => {
  const feed = new StatusFeed(() => {}, () => 100);
  feed.open("I'll work on your request step by step.");
  feed.start("Writing the response", "The model is composing its reply.");
  feed.endRun("stopped");

  const items = feed.snapshot();
  assert.equal(items[1].state, "stopped");
  const terminal = items.at(-1);
  assert.equal(terminal.type, "terminal");
  assert.equal(terminal.state, "stopped");
  assert.match(terminal.text, /You pressed Stop while writing the response\./);
  assert.match(terminal.text, /already finished or delivered stays/);
});

test("failure ends the active area with the reason and what did not run", () => {
  const feed = new StatusFeed(() => {}, () => 100);
  feed.start("Waiting for the model", "Request sent to mock.");
  feed.endRun("failed", "Chat unavailable (HTTP 500).");

  const items = feed.snapshot();
  assert.equal(items[0].state, "failed");
  const terminal = items.at(-1);
  assert.match(
    terminal.text,
    /stopped here while waiting for the model: Chat unavailable \(HTTP 500\)\. Nothing after this point ran/,
  );
});

test("finishing with nothing active is a no-op; active duration grows", () => {
  const feed = new StatusFeed(() => {}, () => 1000);
  feed.open("I'll work on your request step by step.");
  feed.finish("Done.");
  assert.equal(feed.snapshot().length, 1);

  feed.start("Waiting for the model", "Request sent to mock.");
  const items = feed.snapshot(6000);
  assert.equal(items.at(-1).state, "active");
  assert.equal(items.at(-1).durationMs, 5000);
});
