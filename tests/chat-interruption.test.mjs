import test from 'node:test';
import assert from 'node:assert/strict';
import chat from '../src/pages/api/guest/chat.js';
import { consumeNdjson } from '../public/chat-stream.mjs';
import { complete } from '../src/lib/core.mjs';

const partial = 'data: {"choices":[{"delta":{"content":"hello"}}]}\n\n';
async function exercise(t, provider, prompt = 'Suprise me') {
  process.env.ARENA_API_KEY = 'fixture';
  for (const k of ['ARENA_BASE_URL','NEXUS_ACCESS_KEY','NEXUS_REQUIRE_ACCESS_KEY']) delete process.env[k];
  const logs = [];
  t.mock.method(console, 'error', line => {
    if (typeof line === 'string' && line.startsWith('{')) logs.push(JSON.parse(line));
  });
  t.mock.method(globalThis, 'fetch', provider);
  let body = '';
  const res = {
    setHeader() {}, status(n) { this.statusCode = n; return this; },
    json(v) { body = JSON.stringify(v); },
    write(line) { this.headersSent = true; body += line; },
    end(line) { body += line || ''; },
  };
  await chat({headers:{'x-nexus':'1'},method:'POST',body:{model:'mock',stream:true,messages:[{role:'user',content:prompt}]}},res);
  assert.doesNotMatch(body + JSON.stringify(logs), /private detail|fixture|Suprise me|sample website/);
  return {body, logs, status:res.statusCode};
}

test('SSE error after text remains actionable in browser NDJSON', async t => {
  const {body, logs} = await exercise(t, async () => new Response(partial + 'data: {"error":{"code":401,"message":"private detail"}}\n'));
  const failureLog = logs.find((entry) => entry.event === 'chat_failure');
  assert.equal(failureLog.responseStarted, true);
  assert.equal(failureLog.providerCode, '401', 'the provider enum is logged, never its text');
  assert.match(body, /401/);
  assert.doesNotMatch(body, /"done":true/);
  await assert.rejects(consumeNdjson(new Response(body.trim()).body, () => {}), /401/);
});
for (const [name, value, expected] of [
  ['missing marker', partial, /closed the response/],
  ['empty', 'data: [DONE]\n', /empty response/],
  ['malformed', 'data: private detail\n', /invalid response/i],
  ['named error', 'event: error\ndata: {"message":"private detail"}\n\n', /stopped responding mid-answer/],
]) test('HTML request: '+name, async t => {
  const {body,status} = await exercise(t, async () => new Response(value), 'Create a sample website html');
  assert.equal(status,502);
  assert.match(JSON.parse(body).error,expected);
});
test('timeout is not a tool error', async t => {
  const {body} = await exercise(t, async () => {throw new DOMException('private detail','TimeoutError');});
  assert.match(body,/timed out/);
});
test('DONE completes immediately even when upstream does not close cleanly', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(partial + 'data: [DONE]\n\n'));
      const timer = setTimeout(() => c.error(Error('late socket error')),100);
      this.stop = () => clearTimeout(timer);
    }, cancel() { this.stop(); },
  })));
  assert.equal((await complete({}, {}, () => {})).content, 'hello');
});
test('one retry recovers a silent disconnect', async t => {
  let attempts = 0;
  const {body} = await exercise(t, async () => new Response(attempts++ ? partial + 'data: [DONE]\n' : ''));
  assert.equal(attempts, 2);
  assert.match(body, /"done":true/);
});
test('partial text is not replayed after a disconnect', async t => {
  let attempts = 0;
  const {body} = await exercise(t, async () => { attempts++; return new Response(partial); });
  assert.equal(attempts, 1);
  assert.match(body, /INTERRUPTED_PROVIDER_STREAM/);
});
test('incomplete tool JSON cannot run a tool', async t => {
  const event = {choices:[{delta:{tool_calls:[{index:0,function:{name:'create_file',arguments:'{'}}]},finish_reason:'tool_calls'}]};
  const {body} = await exercise(t, async () => new Response('data: '+JSON.stringify(event)), 'Create a sample website html');
  assert.equal(JSON.parse(body).code, 'INVALID_TOOL_ARGUMENTS');
});
test('HTTP 200 containing an authentication error returns a safe 401', async t => {
  const {body,status} = await exercise(t, async () => Response.json({error:{code:'invalid_api_key', message:'private detail'}}));
  assert.equal(status,401);
  assert.match(body,/authenticate/);
});
