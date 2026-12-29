import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// What the model actually receives for an attached file. The bug this pins:
// the shell cut every file at 12,000 characters and said nothing about it, so
// the answer came back as if the model had read the whole thing. A cut must
// now be stated, and a request for the rest must be answered.

const html = fs.readFileSync("public/liquid-glass.html", "utf8");
const source = html.slice(
  html.indexOf("function pgRangeRequest("),
  html.indexOf("/* ───────── live chat: thinking"),
);

function load(files, upload) {
  const calls = [];
  const fn = new Function(
    "pgSessionFiles",
    "pgUpload",
    `${source}\nreturn pgAttachedBlock;`,
  )(
    new Map(Object.entries(files)),
    async (file, question) => {
      calls.push({ name: file.name, question });
      return upload(file, question);
    },
  );
  return { attached: fn, calls };
}

test("an ordinary script reaches the model whole, with no cut note", async () => {
  const text = "[Lines 1-900 of 900 loaded (30000 of 30000 characters)]\n" + "x".repeat(29000);
  const files = { "game.js": { text, size: 30000, ts: 1 } };
  const { attached } = load(files);
  const block = await attached(["game.js"], "review this file");
  assert.equal(block.includes("game.js"), true);
  assert.equal(block.includes("were not sent"), false);
  assert.equal(block.length > 29000, true);
});

test("a file past one message states the exact characters left out", async () => {
  const text = "y".repeat(60000);
  const files = { "big.txt": { text, size: 60000, ts: 1 } };
  const { attached } = load(files);
  const block = await attached(["big.txt"], "summarise");
  assert.match(block, /characters 34001-60000 of 60000 were not sent/);
  assert.match(block, /one message holds 44,000 characters/);
  assert.equal(block.includes("y".repeat(34000)), true);
  assert.equal(block.includes("y".repeat(34001)), false);
});

test("asking for the missing range re-reads the file and sends that range", async () => {
  const text = "y".repeat(60000);
  const files = { "big.txt": { text, size: 60000, ts: 1, file: { name: "big.txt" } } };
  const { attached, calls } = load(files, async (_file, question) => {
    assert.match(question, /characters 34001-45000/);
    return `[Attached file: characters 34001-45000 of 60000]\n${"z".repeat(11000)}`;
  });
  const block = await attached(["big.txt"], "read characters 34001-45000 and summarise that part");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "big.txt");
  assert.match(block, /z{11000}/);
  assert.equal(block.includes("were not sent"), false);
});

test("an upload failure keeps the text already read instead of dropping the file", async () => {
  const files = { "big.txt": { text: "y".repeat(60000), size: 60000, ts: 1, file: { name: "big.txt" } } };
  const { attached } = load(files, async () => {
    throw Error("upload failed");
  });
  const block = await attached(["big.txt"], "read lines 1-50");
  assert.match(block, /y{1000}/);
  assert.match(block, /were not sent/);
});
