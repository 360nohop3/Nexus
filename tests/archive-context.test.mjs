import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {zipSync,unzipSync} from 'fflate';
import {processLocalFile,fullArchiveManifest,editLocalZip,saveLocalArchive,loadLocalArchive} from '../public/zip-browser.mjs';
import {turn,tool} from '../src/lib/core.mjs';
import {runPyodide} from '../src/lib/python.mjs';
import {credentials} from '../src/lib/arena.js';
const enc=new TextEncoder();
const file=bytes=>new File([bytes],'project.zip');
const fixture=file(zipSync({
  'app/public/workspace.html':enc.encode('<main>Workspace</main>'),
  'app/public/nexus.css':enc.encode('body{margin:0}'),
  'app/public/assets/index-BNwWW2Gw.css':enc.encode('a'.repeat(4000)+'b'.repeat(4000)+'END'),
  'app/private.bin':new Uint8Array([0,3]),
  'app/bad.txt':new Uint8Array([0,3]),
  'app/.env':enc.encode('not-for-chat'),
}));
test('attach exposes manifest; UI and CSS prefer source, not generated contents',async()=>{
  const {text}=await processLocalFile(fixture,'Design the new ui');
  assert.match(text,/ZIP manifest: 6 entries/);
  assert.match(text,/<main>Workspace/);
  assert.match(text,/body\{margin/);
  assert.doesNotMatch(text,/aaaaa|not-for-chat/);
  const css=await processLocalFile(fixture,'load CSS');
  assert.match(css.text,/Omitted from automatic previews: app\/public\/assets/);
  assert.doesNotMatch(css.text,/aaaaa/);
});
test('each active ZIP turn can carry the complete manifest and open exact-named text files',async()=>{
  const complete=await fullArchiveManifest(fixture);
  assert.match(complete,/Complete ZIP manifest: 6 entries/);
  assert.ok(complete.includes('app/public/workspace.html'));
  assert.ok(complete.includes('app/private.bin'));
  const file=await processLocalFile(fixture,'read app/public/workspace.html');
  assert.ok(file.text.includes('app/public/workspace.html · complete'));
  assert.match(file.text,/<main>Workspace/);
  await assert.rejects(fullArchiveManifest(fixture,20),/chat context limit/);
});
test('edited ZIP validates paths and preserves untouched entry bytes',async()=>{
  const original=new Map(Object.entries(unzipSync(new Uint8Array(await fixture.arrayBuffer()))));
  const result=await editLocalZip(fixture,[
    {type:'replace',path:'app/public/nexus.css',content:'body{color:teal}'},
    {type:'add',path:'app/public/new.txt',content:'new file'},
  ]);
  const changed=unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
  assert.equal(new TextDecoder().decode(changed['app/public/nexus.css']),'body{color:teal}');
  assert.equal(new TextDecoder().decode(changed['app/public/new.txt']),'new file');
  for(const name of ['app/public/workspace.html','app/public/assets/index-BNwWW2Gw.css','app/private.bin','app/bad.txt','app/.env'])
    assert.deepEqual(changed[name],original.get(name),name);
  await assert.rejects(editLocalZip(fixture,[{type:'add',path:'../escape.txt',content:'x'}]),/unsafe/);
  await assert.rejects(editLocalZip(fixture,[{type:'replace',path:'app/private.bin',content:'x'}]),/text entries/);
});
test('full path and manifest number isolate exact entry, missing and binary are distinct',async()=>{
  for(const q of ['read entry 2','read app/public/nexus.css','open public/nexus.css']){
    const {text}=await processLocalFile(fixture,q);
    assert.match(text,/app\/public\/nexus.css · complete/);
    assert.doesNotMatch(text,/workspace.html/);
  }
  assert.match((await processLocalFile(null,'list')).text,/not attached/);
  assert.match((await processLocalFile(fixture,'read missing/nexus.css')).text,/path not found/);
  for(const i of [4,5])assert.match((await processLocalFile(fixture,'read entry '+i)).text,/unsupported binary/);
  assert.doesNotMatch((await processLocalFile(fixture,'read entry 6')).text,/not-for-chat/);
});
test('bounded single-line bundle continuation has no gap or repetition',async()=>{
  let part=await processLocalFile(fixture,'open entry 3');
  assert.match(part.text,/partial · characters 1-4000/);
  assert.equal(part.text.split('\n')[1],'a'.repeat(4000));
  part=await processLocalFile(fixture,'continue',part.next);
  assert.equal(part.text.split('\n')[1],'b'.repeat(4000));
  part=await processLocalFile(fixture,'next chunk',part.next);
  assert.match(part.text,/8001-8003[\s\S]*END$/);
  assert.equal(part.next,null);
  assert.match((await processLocalFile(fixture,'continue',part.next)).text,/No next range/);
});
test('manifest cursor starts after last row',async()=>{
  const f=file(zipSync(Object.fromEntries(Array.from({length:55},(_,i)=>[`${i}.txt`,enc.encode('x')]))));
  const first=await processLocalFile(f,'manifest');
  assert.match(first.text,/Entries 1-50/);
  const second=await processLocalFile(f,'next page',first.next);
  assert.match(second.text,/Entries 51-55/);
  assert.equal(second.next,null);
});
test('restore is chat scoped and includes next cursor; unavailable storage fails closed',async t=>{
  const records=new Map();
  const store={put:(v,k)=>records.set(k,v),get(k){const req={result:records.get(k)};setImmediate(()=>req.onsuccess());return req}};
  t.after(()=>{delete globalThis.indexedDB});
  globalThis.indexedDB={open(){const req={result:{close(){},transaction(){const tx={objectStore:()=>store};setImmediate(()=>tx.oncomplete?.());return tx}}};setImmediate(()=>req.onsuccess());return req}};
  const first=await processLocalFile(fixture,'read entry 3');
  assert.equal(await saveLocalArchive(fixture,'chat1',first.next),true);
  assert.equal(await loadLocalArchive('chat2'),null);
  const restored=await loadLocalArchive('chat1');
  assert.match((await processLocalFile(restored.file,'continue',restored.next)).text,/4001-8000/);
  delete globalThis.indexedDB;
  assert.equal(await loadLocalArchive('chat1'),null);
});
test('archive limits and untrusted headers fail closed',async()=>{
  const read=bytes=>processLocalFile(file(bytes),'read entry 1');
  await assert.rejects(read(zipSync({'../bad.txt':enc.encode('x')})),/unsafe/);
  await assert.rejects(read(zipSync(Object.fromEntries(Array.from({length:501},(_,i)=>[`${i}.txt`,new Uint8Array()])))),/500/);
  await assert.rejects(processLocalFile({size:50000001},''),/50000000/);
  await assert.rejects(read(new Uint8Array(25)),/corrupt/);
  for(const [field,value,error] of [[38,0xa0000000,/symbolic/],[8,1,/password/],[24,200000001,/200000000/],[16,0,/checksum/]]){
    const data=zipSync({'a.txt':enc.encode('hello'.repeat(60))});
    const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
    const dir=view.getUint32(data.length-6,true);
    if(field===8)view.setUint16(dir+field,value,true);else view.setUint32(dir+field,value,true);
    await assert.rejects(read(data),error);
  }
});
test('UI design removes Python from offered tools and blocks unsolicited calls',async()=>{
  let invoked=0,calls=0,text='';
  const python=tool('run_code','python',{},[],()=>{invoked++});
  await turn({messages:[{role:'user',content:'Design the new ui'}]},[python],async body=>{
    assert(!body.tools?.some(t=>t.function.name==='run_code'));
    if(!calls++)return {tool_calls:[{id:'x',function:{name:'run_code',arguments:'{}'}}]};
    return {content:'Keep navigation above the responsive workspace.'};
  },e=>{text+=e.delta||''});
  assert.equal(invoked,0);assert.match(text,/responsive workspace/);
});
test('Python host resolves from a different working directory',async()=>{
  const root=process.cwd();
  try{process.chdir(tmpdir());const result=await runPyodide({code:'print(17+4)'},{stdlib:true});assert.match(result.stdout,/21/)}finally{process.chdir(root)}
});
test('missing Arena credentials identify deployment environment and redeploy',()=>{
  const before=process.env;
  try{for(const env of ['preview','production']){
    process.env={...before,VERCEL_ENV:env,ARENA_API_KEY:''};
    let message;
    credentials({status(n){assert.equal(n,503);return this},json(data){message=data.error}});
    assert.match(message,new RegExp('for '+env+'\\. Save, then redeploy','i'));
  }}finally{process.env=before}
});
