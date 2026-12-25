import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { artifactTools } from '../src/lib/artifacts.mjs';
import { turn, complete } from '../src/lib/core.mjs';
import { observe } from '../src/lib/capabilities.mjs';
import { toolDiagnostics } from '../src/lib/tools.mjs';
import { parsePins, runtimeMode } from '../src/lib/packages.mjs';
import { runPyodide } from '../src/lib/python.mjs';

const payload = {model:'small-fixture',max_tokens:16000,messages:[{role:'user',content:'Create a JSON file'}]};
const call = {id:'file',function:{name:'create_file', arguments:JSON.stringify({name:'out.json',content:'{"ok":true}'})}};
function harness(t, replies) {
  const requests=[], events=[];
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    requests.push(JSON.parse(opts.body));
    const row = replies.shift();
    assert.ok(row,'unexpected retry');
    return row.error ? Response.json(row,{status:400}) : Response.json({choices:[row]});
  });
  const run=()=>turn(payload,artifactTools,(p,e)=>complete({base:'https://fixture.invalid',key:'test'},p,e),event=>events.push(event));
  return {run,requests,events};
}
for(const alternate of [false,true]) test(`budget rejection keeps schemas, negotiates once (alternate=${alternate})`,async t=>{
  observe(payload.model,'none');
  const error = {param:'max_tokens',message:alternate?'Unsupported parameter. Use max_completion_tokens instead.':'max_tokens must be at most 2048'};
  const h=harness(t,[{error},{message:{tool_calls:[call,call]}},{message:{content:'done'}}]);
  await h.run();
  assert.equal(h.requests.length,3);
  assert.equal(h.requests[0].max_tokens,4000);
  assert.equal(h.requests[1].max_tokens,alternate?undefined:2048);
  assert.equal(h.requests[1].max_completion_tokens,alternate?4000:undefined);
  assert.ok(h.requests.every(r=>r.tools.length===4));
  assert.equal(h.events.filter(e=>e.artifact).length,1);
});
test('lower cap plus repeated truncation cannot deliver a syntactically valid partial call',async t=>{
  const length={finish_reason:'length',message:{tool_calls:[call]}};
  const h=harness(t,[{error:{param:'max_tokens',message:'maximum is 1024'}},length,length,length]);
  await assert.rejects(h.run(),/output limit/);
  assert.deepEqual(h.requests.map(r=>r.max_tokens),[4000,1024,1024,1024]);
  assert.ok(!h.events.some(e=>e.artifact || e.step));
});
test('truncated second argument blocks the entire batch',async t=>{
  const h=harness(t,[{message:{tool_calls:[call,{...call,function:{...call.function,arguments:'{"name":'}}]}}]);
  await assert.rejects(h.run(),/incomplete tool arguments/);
  assert.equal(h.events.length,0);
});
test('no replay after a completed tool',async t=>{
  // The wrap-up call after delivery fails (output limit): the turn must not
  // replay the tool, and must close gracefully via one plain-text call
  // instead of rejecting despite the file already being delivered.
  const h=harness(t,[{message:{tool_calls:[call]}},{finish_reason:'length',message:{tool_calls:[call]}},{message:{content:'done'}}]);
  await h.run();
  assert.equal(h.requests.length,3);
  assert.equal(h.requests[2].tools,undefined);
  assert.equal(h.events.filter(e=>e.artifact).length,1);
  assert.ok(h.events.some(e=>e.delta==='done'));
});
test('invalid output bodies do not emit downloads',()=>{
  for (const [name,content] of [['a.json','{'],['a.html','<html>'],['a.zip','bad'],['a.txt',undefined]]) {
    const events=[];
    assert.throws(()=>artifactTools[0].run({name,content},event=>events.push(event)));
    assert.equal(events.length,0);
  }
});
test('missing schema logs are explicit without user contents',async t=>{
  const logs=[];
  t.mock.method(console,'warn',message=>logs.push(JSON.parse(message)));
  await turn({model:'test',messages:[{role:'user',content:'private prompt'}]},[],async()=>({content:'reply'}),()=>{});
  assert.deepEqual(logs,[{event:'chat_tools_missing',model:'test',mode:'unknown',count:0,schemas:'missing'}]);
});
test('registry reasons follow trimmed server settings without exposing values',t=>{
  for(const key of ['FAL_KEY','OPENAI_API_KEY','NEXUS_DOCUMENTS']) {
    const previous=process.env[key];
    t.after(()=>{if(previous===undefined) delete process.env[key]; else process.env[key]=previous;});
    process.env[key]='  ';
  }
  const off=toolDiagnostics();
  assert.match(off.disabled.generate_image,/FAL_KEY/);
  assert.match(off.disabled.text_to_speech,/OPENAI_API_KEY/);
  assert.match(off.disabled.create_document,/NEXUS_DOCUMENTS/);
  process.env.OPENAI_API_KEY='not-a-live-value';
  const on=toolDiagnostics();
  assert.ok(on.enabled.includes('generate_image') && on.enabled.includes('text_to_speech'));
  assert.ok(!on.enabled.includes('generate_video'));
  assert.doesNotMatch(JSON.stringify(on),/not-a-live-value/);
});
test('runtime missing, incomplete or verified package set',()=>{
  assert.equal(runtimeMode(path=>!path.endsWith('python_stdlib.zip')),'unavailable');
  assert.equal(runtimeMode(()=>true,()=>[]),'stdlib');
  assert.equal(runtimeMode(()=>true,()=>Array(15)),'full');
  assert.throws(()=>parsePins('invalid'),/15/);
  assert.throws(()=>parsePins(Array(15).fill('a'.repeat(64)+'  vendor/py/a.whl').join('\n')),/duplicate/);
  assert.throws(()=>runPyodide({code:'pass',archiveFiles:[{name:'dir/credentials.json',content:'not for worker'}]}),/unsafe/);
});
for(const network of [false,true]) test(`offline setup identifies ${network?'network':'hash'} failures and leaves no partial wheels`,t=>{
  const cwd=mkdtempSync(join(tmpdir(),'wheel-test-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  mkdirSync(join(cwd,'vendor'));
  copyFileSync('vendor/wheels.sha256',join(cwd,'vendor/wheels.sha256'));
  const url=new URL('../scripts/fetch-wheels.mjs',import.meta.url);
  const child=spawnSync(process.execPath,['--input-type=module','-e',`globalThis.fetch=async()=>{if(${network}) throw Error('network offline'); return new Response('broken')};await import('${url}')`],{cwd,encoding:'utf8'});
  assert.notEqual(child.status,0);
  assert.match(child.stderr,/Python setup failed for .*\.whl/);
  assert.match(child.stderr,network?/network offline/:/SHA-256 mismatch/);
  assert.deepEqual(readdirSync(join(cwd,'vendor/py')),[]);
});
test('a filtered tool response cannot produce a download',async t=>{
  const h=harness(t,[{finish_reason:'content_filter',message:{tool_calls:[call]}}]);
  await assert.rejects(h.run(),/invalid response/);
  assert.equal(h.events.length,0);
});
test('local archive edit protocol cannot call the fresh ZIP builder',async()=>{
  const messages=[{role:'user',content:'Previously attached ZIP data'},{role:'user',content:'create a zip'}];
  await assert.rejects(turn({archiveEdit:true,messages},artifactTools,async request=>{
    assert.equal(request.tools,undefined);
    assert.equal(request.archiveEdit,undefined);
    return {tool_calls:[call]};
  },()=>{}),/No ZIP edited/);
});

test('429 responses honor Retry-After before retrying', async t => {
  let calls = 0;
  const started = Date.now();
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1)
      return new Response(JSON.stringify({ error: { message: 'slow down' } }), {
        status: 429,
        headers: { 'Retry-After': '1' },
      });
    return Response.json({ choices: [{ message: { content: 'ok' } }] });
  });
  const out = await complete(
    { base: 'https://fixture.invalid', key: 'test' },
    { model: 'm', messages: [{ role: 'user', content: 'hi' }] },
    () => {},
  );
  assert.equal(out.content, 'ok');
  assert.equal(calls, 2);
  assert.ok(Date.now() - started >= 950, 'waited for Retry-After');
});
