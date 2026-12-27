import { zipSync } from "fflate";
import test from "node:test";
import assert from "node:assert/strict";
import { publicAddress, download, readable, search, sharingCandidates, loginProtectedPage, driveConfirmationCandidates, resolveSharedFile, transfernowCandidates, transfernowTransferId, transfernowFileIds } from "../src/lib/web.mjs";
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
test("Google Drive confirmation token is followed and a fetched archive is cached", async () => {
  const html = `<form action="https://drive.usercontent.google.com/download"><input name="export" value="download"><input name="id" value="abc"><input name="confirm" value="t-confirm"></form>`;
  const candidates = driveConfirmationCandidates(html, "https://drive.google.com/uc?export=download&id=abc");
  assert.equal(candidates.length, 1);
  assert.match(candidates[0], /confirm=t-confirm/);
  let calls = 0;
  const fetchFile = async (url) => {
    calls++;
    if (calls === 1) return { url, type: "text/html", name: "", buffer: Buffer.from(html) };
    return { url, type: "application/zip", name: "archive.zip", buffer: Buffer.from(zipSync({"readme.txt":Buffer.from("ok")})) };
  };
  const raw = "https://drive.google.com/file/d/cache-fixture/view";
  const first = await resolveSharedFile(raw, fetchFile);
  const second = await resolveSharedFile(raw, async () => { throw Error("cache miss"); });
  assert.deepEqual(second.buffer, first.buffer);
  assert.equal(calls, 2);
});
test("Google Drive ZIP reports rate limits and download failures distinctly", async () => {
  await assert.rejects(
    resolveSharedFile("https://drive.google.com/file/d/rate-fixture/view", async () => { throw Object.assign(Error("Busy"), { statusCode: 429 }); }),
    /rate limit/i,
  );
  await assert.rejects(
    resolveSharedFile("https://drive.google.com/file/d/timeout-fixture/view", async () => { throw Error("Download timed out."); }),
    /timed out/i,
  );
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

import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
const driveLink = id=>`https://drive.google.com/file/d/${id}/view?resourcekey=public-fixture`;
const validZip=Buffer.from(zipSync({'hello.txt':Buffer.from('ok')}));
test('Drive redirects pin each public hop and reject private redirects', async()=>{
  const addresses=[];
  const resolve=async host=>[{address:host==='bad.invalid'?'127.0.0.1':'8.8.8.8'}];
  let target='https://drive.usercontent.google.com/download?id=x';
  const transport=(url,opts,receive)=>{
    opts.lookup(url.hostname,{},(_,ip)=>addresses.push(ip));
    const first=url.hostname==='drive.google.com';
    const res=Readable.from(first?[]:[validZip]);
    res.statusCode=first?302:200;
    res.headers=first?{location:target}:{'content-type':'application/zip'};
    receive(res);
    return new EventEmitter();
  };
  const result=await download(driveLink('redirect'),resolve,{transport});
  assert.deepEqual(result.buffer,validZip);
  assert.deepEqual(addresses,['8.8.8.8','8.8.8.8']);
  target='https://bad.invalid/download';
  await assert.rejects(download(driveLink('redirect'),resolve,{transport}),/private/);
  target='https://example.org:8888/download';
  await assert.rejects(download(driveLink('redirect'),resolve,{transport}),/port/);
});
test('Drive follows confirmation on redirected host, keeps resource key and rejects login responses',async()=>{
  let calls=0;
  const fetchFile=async url=>{
    calls++;
    if(calls===1){
      assert.match(url,/resourcekey=public-fixture/);
      return {url:'https://drive.usercontent.google.com/download',type:'text/html',buffer:Buffer.from('<form action="/download"><input name="confirm" value="t"><input name="uuid" value="abc"><input name="id" value="x"></form>')};
    }
    assert.equal(new URL(url).searchParams.get('uuid'),'abc');
    return {url:'https://accounts.google.com/login',type:'text/html',buffer:Buffer.from('login')};
  };
  await assert.rejects(resolveSharedFile(driveLink('confirmed-login'),fetchFile),/login/);
  assert.equal(calls,2);
});
test('Drive errors do not conflate busy servers, missing files or rate limits',async()=>{
  for(const [statusCode,expected] of [[503,/Could not download/],[404,/Shared file not found/],[429,/rate limit/],[403,/permission/]])
    await assert.rejects(resolveSharedFile(driveLink('http'+statusCode),async()=>{throw Object.assign(Error('Busy'),{statusCode});}),expected);
});
test('incomplete ZIP never cached and successful entries evicted after three keys',async()=>{
  let count=0;
  const fetchFile=async url=>({url,type:'application/zip',buffer:++count===1?validZip.subarray(0,20):validZip});
  await assert.rejects(resolveSharedFile(driveLink('bounded0'),fetchFile),/corrupt/);
  for(const i of [0,0,1,2,3,0]) await resolveSharedFile(driveLink('bounded'+i),fetchFile);
  assert.equal(count,6);
});

test("transfernow candidates prioritize download paths", () => {
  const html = `<a href="https://www.transfernow.net/en/prices">Pricing</a><script>{"downloadUrl":"https://cdn.example.com/a.zip?sig=1","p":"/en/dl/2026abc/key7/site.zip"}</script>`;
  const c = transfernowCandidates(html, "https://www.transfernow.net/dl/2026abc");
  assert.equal(c[0], "https://www.transfernow.net/en/dl/2026abc/key7/site.zip");
  assert.ok(c.includes("https://cdn.example.com/a.zip?sig=1"));
});
test("sharing resolver survives a dead candidate and finds the real file", async () => {
  const good = Buffer.from(zipSync({ "readme.txt": Buffer.from("ok") }));
  const html = `<script>window.__x={"/dl/junk-first/key":"x","/dl/abc123/key9/site.zip":"y"}</script>`;
  const fetchFile = async (url) => {
    if (url === "https://www.transfernow.net/dl/abc123")
      return { url, type: "text/html", name: "", buffer: Buffer.from(html) };
    if (url.includes("junk-first")) {
      const e = Error("Shared file not found (HTTP 404).");
      e.safe = true;
      throw e;
    }
    if (url.endsWith("site.zip"))
      return { url, type: "application/zip", name: "site.zip", buffer: good };
    const e = Error("unexpected " + url);
    e.safe = true;
    throw e;
  };
  const file = await resolveSharedFile("https://www.transfernow.net/dl/abc123", fetchFile);
  assert.equal(file.name, "site.zip");
  assert.deepEqual(file.buffer, good);
});
test("transfernow not-found page yields a clear expired-link message", async () => {
  const fetchFile = async (url) => ({
    url,
    type: "text/html",
    name: "",
    buffer: Buffer.from("<title>Transfer not found</title><h1>Transfer not found</h1>"),
  });
  await assert.rejects(
    resolveSharedFile("https://www.transfernow.net/dl/expired123", fetchFile),
    /expired \(free links last 7 days\)/,
  );
});
test("transfernow transfer id comes from /dl/ path or utm_source", () => {
  assert.equal(transfernowTransferId("https://www.transfernow.net/dl/20261227Q8GqTIbq"), "20261227Q8GqTIbq");
  assert.equal(transfernowTransferId("https://www.transfernow.net/en/c1d?utm_source=20261227Q8GqTIbq"), "20261227Q8GqTIbq");
  assert.equal(transfernowTransferId("https://www.transfernow.net/en"), null);
});
test("transfernow file ids are read from landing flight data, zip first", () => {
  const html = `<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"transfer":{"id":"20261227Q8GqTIbq","files":[{"id":"note1111x","name":"notes.txt","size":42},{"multipartUpload":{"uploadId":"2~abc"},"size":12400000,"name":"Nexus-arena.zip","id":"zip22222x"}]}}}}</script>`;
  assert.deepEqual(transfernowFileIds(html, "20261227Q8GqTIbq"), ["zip22222x", "note1111x"]);
});
test("transfernow resolver mints a storage URL via the internal API and sends Referer", async () => {
  const good = Buffer.from(zipSync({ "readme.txt": Buffer.from("ok") }));
  const tid = "20261227Q8GqTIbq";
  const landing = `<script type="application/json">{"props":{"pageProps":{"files":[{"id":"zip22222x","name":"Nexus-arena.zip","size":12400000}]}}}</script><h1>File is ready</h1>`;
  const storage = "https://storage-prod-eu-west-1-a.transfernow.net/files/2026-12-27%2Fhash%2F20261227Q8GqTIbq%2Fzip22222x%2FNexus-arena.zip?bucketName=tnow-prod-eu-west-1-1&singleFile=true";
  const seen = [];
  const fetchFile = async (url, opts) => {
    seen.push({ url, opts });
    if (url === `https://www.transfernow.net/dl/${tid}`)
      return { url, type: "text/html", name: "", buffer: Buffer.from(landing) };
    if (url === `https://www.transfernow.net/api/transfer/v2/transfers/${tid}/files/zip22222x`)
      return { url, type: "application/json", name: "", buffer: Buffer.from(JSON.stringify({ url: storage })) };
    if (url === storage)
      return { url, type: "application/zip", name: "Nexus-arena.zip", buffer: good };
    const e = Error("unexpected " + url); e.safe = true; throw e;
  };
  const file = await resolveSharedFile(`https://www.transfernow.net/dl/${tid}`, fetchFile);
  assert.deepEqual(file.buffer, good);
  const storedCall = seen.find((s) => s.url === storage);
  assert.equal(storedCall?.opts?.headers?.Referer, "https://www.transfernow.net/");
});
test("transfernow resolver accepts file bytes returned directly by a download route", async () => {
  const good = Buffer.from(zipSync({ "a.txt": Buffer.from("hi") }));
  const tid = "20261227Q8GqTIbqX";
  const landing = `{"files":[{"id":"zip22222x","name":"x.zip","size":10}]}`;
  const fetchFile = async (url) => {
    if (url === `https://www.transfernow.net/dl/${tid}`)
      return { url, type: "text/html", name: "", buffer: Buffer.from(landing) };
    if (url.includes(`/files/zip22222x/download`))
      return { url, type: "application/zip", name: "x.zip", buffer: good };
    const e = Error("nope " + url); e.safe = true; throw e;
  };
  const file = await resolveSharedFile(`https://www.transfernow.net/dl/${tid}`, fetchFile);
  assert.deepEqual(file.buffer, good);
});
test("transfernow resolver explains the upload fallback when minting is unreachable", async () => {
  const tid = "20261227Q8GqTIbqY";
  const landing = `{"files":[{"id":"zip22222x","name":"x.zip","size":10}]}`;
  const seen = [];
  const fetchFile = async (url) => {
    seen.push(url);
    if (url === `https://www.transfernow.net/dl/${tid}`)
      return { url, type: "text/html", name: "", buffer: Buffer.from(landing) };
    const e = Error("Shared file not found (HTTP 404)."); e.safe = true; throw e;
  };
  await assert.rejects(
    resolveSharedFile(`https://www.transfernow.net/dl/${tid}`, fetchFile),
    /interactive browser session.*upload it here instead/i,
  );
  assert.ok(seen.some((u) => u.includes("/api/transfer/v2/transfers/")));
});
test("download sends method, body and TransferNow Referer through the transport", async () => {
  const calls = [];
  const transport = (url, opts, receive) => {
    const res = Readable.from([Buffer.from('{"url":"https://storage-prod-x.transfernow.net/f.zip"}')]);
    res.statusCode = 200;
    res.headers = { "content-type": "application/json" };
    receive(res);
    return { on() {}, end(body) { calls.push({ url: url.href, method: opts.method, headers: opts.headers, sentBody: body }); } };
  };
  const resolve = async () => [{ address: "8.8.8.8" }];
  const out = await download("https://www.transfernow.net/api/transfer/v2/transfers/T1/files/F1/download", resolve, { transport, method: "POST", body: "{}" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].sentBody, "{}");
  assert.equal(calls[0].headers["Content-Type"], "application/json");
  assert.equal(calls[0].headers.Referer, "https://www.transfernow.net/");
  assert.match(out.buffer.toString(), /storage-prod-x/);
  assert.equal(out.headers["content-type"], "application/json");
});
test("transfernow candidates rank the /d/start button link first", () => {
  const html = `<a href="https://www.transfernow.net/en/prices">Pricing</a><a href="https://www.transfernow.net/en/d/start?utm_source=T1234567890123456&utm_term=abc123">Download file</a>`;
  const c = transfernowCandidates(html, "https://www.transfernow.net/dl/T1234567890123456");
  assert.match(c[0], /\/en\/d\/start\?utm_source=T1234567890123456&utm_term=abc123/);
  assert.ok(c.some((u) => u.includes("/en/prices")));
});
test("a candidate landing on Transfer not found does not abort resolution", async () => {
  const good = Buffer.from(zipSync({ "readme.txt": Buffer.from("ok") }));
  const tid = "20261227ZZZZZZZZ";
  const landing = `<a href="/en/prices">Pricing</a><a href="/en/dlfile">mirror</a>`;
  const fetchFile = async (url) => {
    if (url === `https://www.transfernow.net/dl/${tid}`)
      return { url, type: "text/html", name: "", buffer: Buffer.from(landing) };
    if (url.endsWith("/en/prices"))
      return { url: "https://www.transfernow.net/en/d/notfound", type: "text/html", name: "", buffer: Buffer.from("<h1>Transfer not found</h1>") };
    if (url.includes("/api/transfer/v2/transfers/")) { const e = Error("no"); e.safe = true; throw e; }
    if (url.endsWith("/en/dlfile"))
      return { url, type: "application/zip", name: "x.zip", buffer: good };
    const e = Error("unexpected " + url); e.safe = true; throw e;
  };
  const file = await resolveSharedFile(`https://www.transfernow.net/dl/${tid}`, fetchFile);
  assert.deepEqual(file.buffer, good);
});
test("transfernow resolver follows the landing /d/start link with landing Referer and cookies", async () => {
  const good = Buffer.from(zipSync({ "report.md": Buffer.from("# hi") }));
  const tid = "20261227aVQpcOJI";
  const startLink = `https://www.transfernow.net/en/d/start?utm_source=${tid}&utm_term=d2U8JI`;
  const landing = `<a href="/en/prices">Pricing</a><a href="${startLink}">Download file</a>`;
  const seen = [];
  const fetchFile = async (url, opts) => {
    seen.push({ url, opts });
    if (url === `https://www.transfernow.net/dl/${tid}`)
      return { url: `https://www.transfernow.net/en/cld?utm_source=${tid}`, type: "text/html", name: "", buffer: Buffer.from(landing), headers: { "set-cookie": ["tn_session=abc123; Path=/; HttpOnly", "cf_clearance=xyz; Path=/"] } };
    if (url === startLink)
      return { url, type: "application/zip", name: "report.zip", buffer: good };
    const e = Error("unexpected " + url); e.safe = true; throw e;
  };
  const file = await resolveSharedFile(`https://www.transfernow.net/dl/${tid}`, fetchFile);
  assert.deepEqual(file.buffer, good);
  const call = seen.find((x) => x.url === startLink);
  assert.equal(call?.opts?.headers?.Referer, `https://www.transfernow.net/en/cld?utm_source=${tid}`);
  assert.equal(call?.opts?.headers?.Cookie, "tn_session=abc123; cf_clearance=xyz");
  assert.ok(!seen.some((x) => x.url.includes("/api/transfer/v2/")));
});
