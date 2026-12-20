import test from "node:test";
import assert from "node:assert/strict";
import { publicAddress, download, readable, search, sharingCandidates, loginProtectedPage } from "../src/lib/web.mjs";
test("private addresses and mixed DNS", async () => {
  for (const a of [
    "127.0.0.1",
    "10.1.2.3",
    "192.168.1.1",
    "169.254.169.254",
    "::1",
    "::ffff:127.0.0.1",
    "172.16.1.1",
    "0.0.0.0",
  ])
    assert.equal(publicAddress(a), false);
  assert.ok(publicAddress("8.8.8.8"));
  await assert.rejects(
    download("https://example.com", async () => [
      { address: "8.8.8.8" },
      { address: "10.0.0.1" },
    ]),
    /private/,
  );
});
test("public sharing pages with sign-in navigation are not mistaken for private files", () => {
  const html = `<nav><a href="/signin">Sign in</a></nav><div data-download-url="/api/download?token=abc">Download</div><script>window.state={"downloadUrl":"https:\\/\\/cdn.example.org\\/files\\/archive.zip?token=1"}</script>`;
  assert.equal(loginProtectedPage(html), false);
  const candidates = sharingCandidates(html, "https://www.transfernow.net/dl/public");
  assert.ok(candidates.includes("https://www.transfernow.net/api/download?token=abc"));
  assert.ok(candidates.includes("https://cdn.example.org/files/archive.zip?token=1"));
  assert.equal(loginProtectedPage(`<form><input type="password"></form>`), true);
  assert.equal(loginProtectedPage("This file is password protected"), true);
});
test("extract", () =>
  assert.equal(
    readable({
      type: "text/html",
      buffer: Buffer.from("<script>bad</script><main>yes</main>"),
    }).text,
    "yes",
  ));
test("Tavily", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ results: [{ content: "yes" }] }),
  );
  assert.equal((await search({ query: "x" }))[0].text, "yes");
});
