import { sensitive } from "./archive-policy.mjs";
const TEXT_EXTENSIONS =
  "txt md csv json js jsx ts tsx py sql java css html log cpp rs go xml yaml yml tsv jsonl toml ini cfg sh c h hpp php rb kt swift htm svg ipynb".split(
    " ",
  );
import { unzipSync } from "./assets/fflate-browser.mjs";
import { zipSync } from "./assets/fflate-zip.mjs";

const MAX_FILE = 50_000_000,
  MAX_ENTRIES = 500,
  MAX_EXPANDED = 200_000_000;
const archiveExtensions = new Set([...TEXT_EXTENSIONS, "mjs", "cjs", "vue", "svelte", "scss", "less"]);
const textExt = {
  test: (name) => archiveExtensions.has(name.toLowerCase().split(".").pop()),
};
const fail = (message) => {
  throw Error(message);
};

function manifest(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const min = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let p = bytes.length - 22; p >= min; p--)
    if (view.getUint32(p, true) === 0x06054b50) {
      eocd = p;
      break;
    }
  if (eocd < 0) fail("ZIP is corrupt or has an unsupported format.");
  const disk = view.getUint16(eocd + 4, true),
    dirDisk = view.getUint16(eocd + 6, true);
  const count = view.getUint16(eocd + 10, true),
    dirSize = view.getUint32(eocd + 12, true),
    dirOffset = view.getUint32(eocd + 16, true);
  if (disk || dirDisk) fail("Multi-disk ZIPs are not supported.");
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff)
    fail(`ZIP64 is unsupported; this archive is ${bytes.length} bytes (standard ZIP limit: ${MAX_FILE} bytes).`);
  if (count > MAX_ENTRIES)
    fail(`ZIP contains ${count} entries; the limit is ${MAX_ENTRIES}.`);
  if (dirOffset + dirSize !== eocd || eocd + 22 + view.getUint16(eocd + 20,true) !== bytes.length || view.getUint16(eocd + 8,true) !== count) fail("ZIP central directory is corrupted.");
  const decoder = new TextDecoder("utf-8", {fatal:true});
  let p = dirOffset,
    expanded = 0;
  const items = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50)
      fail("ZIP central directory is corrupted.");
    const flags = view.getUint16(p + 8, true),
      size = view.getUint32(p + 24, true);
    const nl = view.getUint16(p + 28, true),
      el = view.getUint16(p + 30, true),
      cl = view.getUint16(p + 32, true);
    const attrs = view.getUint32(p + 38, true),
      end = p + 46 + nl + el + cl;
    if (end > bytes.length) fail("ZIP central directory is corrupted.");
    if (flags & 0x41)
      fail("This ZIP is password-protected. Upload an unprotected copy.");
    const name = decoder
      .decode(bytes.subarray(p + 46, p + 46 + nl))
      .replaceAll("\\", "/");
    if (name.length > 2000)
      fail(`ZIP entry path is ${name.length} characters; maximum is 2,000.`);
    if (
      !name ||
      name.startsWith("/") ||
      /^[a-zA-Z]:/.test(name) ||
      name.split("/").some((part) => part === "..")
    )
      fail("ZIP contains an unsafe path and was blocked.");
    if (((attrs >>> 16) & 0xf000) === 0xa000)
      fail("ZIP contains a symbolic link and was blocked.");
    const offset = view.getUint32(p + 42, true), method = view.getUint16(p + 10, true);
    const compressed = view.getUint32(p + 20, true);
    if (![0, 8].includes(method)) fail("Unsupported ZIP compression method.");
    if (offset + 30 > dirOffset || view.getUint32(offset,true) !== 0x04034b50 ||
        view.getUint16(offset+6,true) !== flags || view.getUint16(offset+8,true) !== method ||
        view.getUint16(offset+26,true) !== nl || name.includes("\\") ||
        decoder.decode(bytes.subarray(offset+30,offset+30+nl)) !== name ||
        offset+30+nl+view.getUint16(offset+28,true)+compressed > dirOffset ||
        (method === 0 && size !== compressed)) fail("Corrupt ZIP local header or inconsistent entry size.");
    expanded += size;
    if (/[\x00-\x1f]/.test(name) || items.some((x) => x.name === name))
      fail("Duplicate or invalid ZIP entry name.");
    items.push({ name, size, offset, central:p, end, dataEnd:offset+30+nl+view.getUint16(offset+28,true)+compressed, crc: view.getUint32(p+16,true), type: name.endsWith("/") ? "directory" : "file" });
    p = end;
  }
  if (p !== eocd) fail("Corrupt ZIP directory size.");
  if (expanded > MAX_EXPANDED)
    fail(`ZIP expands to ${expanded} bytes; limit is ${MAX_EXPANDED} bytes.`);
  const ordered = [...items].sort((a,b)=>a.offset-b.offset);
  ordered.forEach((entry,index)=>{
    entry.localEnd = ordered[index+1]?.offset ?? dirOffset;
    if (entry.dataEnd > entry.localEnd) fail("Overlapping ZIP entries.");
  });
  return { items, expanded };
}

function safeEntryName(value) {
  const name = typeof value === "string" ? value : "";
  if (name.includes("\\") || name.split("/").some(part => !part || part === "." || part === "__proto__")) fail("Invalid or unsafe ZIP path.");
  if (
    !name ||
    name.length > 2000 ||
    name.startsWith("/") ||
    /^[a-z]:/i.test(name) ||
    name.split("/").some((part) => part === "..") ||
    /[\x00-\x1f]/.test(name)
  )
    fail("ZIP edit path is invalid or unsafe; absolute paths and traversal are blocked.");
  return name;
}

export async function editLocalZip(file, operations) {
  if (!file || file.size > MAX_FILE) fail(`ZIP size is ${file?.size || 0} bytes; allowed maximum is ${MAX_FILE} bytes.`);
  if (!Array.isArray(operations) || !operations.length || operations.length > 20)
    fail("Provide 1-20 ZIP operations per edit request.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = manifest(bytes);
  const entries = unzipSync(bytes);
  for (const item of info.items) checkData(entries[item.name], item);
  const before = new Set(info.items.filter(item=>item.type === "file").map(item=>item.name));
  const touched = new Set();
  const changes = Object.create(null);
  for (const op of operations) {
    if (!op || !["replace", "add", "rename"].includes(op.type) ||
        Object.keys(op).some(key=>!["type","path",op.type === "rename" ? "to" : "content"].includes(key)))
      fail("Invalid ZIP edit operation.");
    const path = safeEntryName(op.path);
    const target = op.type === "rename" ? safeEntryName(op.to) : path;
    if (sensitive.test(path) || sensitive.test(target)) fail("Sensitive entry edits are blocked.");
    if (!textExt.test(path) || !textExt.test(target)) fail("Only supported text entries can be modified.");
    if (touched.has(path) || touched.has(target)) fail(`Duplicate ZIP operation: ${path}`);
    if (op.type !== "add") {
      if (!before.has(path)) fail(`Cannot ${op.type} missing ZIP entry: ${path}`);
      if (decode(entries[path]) === null) fail(`Cannot modify binary entry: ${path}`);
    }
    if (op.type !== "replace" && Object.hasOwn(entries,target)) fail(`ZIP entry already exists: ${target}`);
    if (op.type === "rename") changes[target] = entries[path];
    else {
      if (typeof op.content !== "string" || op.content.length > 2_000_000 || op.content.includes("\0")) fail("Expected text up to 2,000,000 characters.");
      const data = new TextEncoder().encode(op.content);
      if (decode(data) !== op.content) fail("Invalid Unicode text.");
      changes[target] = data;
    }
    touched.add(path);
    touched.add(target);
  }
  const keep = info.items.filter(item=>!touched.has(item.name));
  const expanded = keep.reduce((n,item)=>n+item.size,0)+Object.values(changes).reduce((n,data)=>n+data.length,0);
  if (expanded > MAX_EXPANDED) fail(`Edited ZIP expands to ${expanded} bytes; limit is ${MAX_EXPANDED} bytes.`);
  const patch = zipSync(changes, {level:6});
  // Preserve untouched local records, including compressed data and descriptors.
  // Only the local offset in each copied central record needs rewriting.
  const locals = [], directory = [];
  let offset = 0, size = 0;
  function append(source, items) {
    for (const item of items) {
      const local = source.subarray(item.offset,item.localEnd);
      const row = source.slice(item.central,item.end);
      new DataView(row.buffer).setUint32(42,offset,true);
      locals.push(local); directory.push(row);
      offset += local.length; size += row.length;
    }
  }
  append(bytes,keep);
  append(patch,manifest(patch).items);
  if (locals.length > MAX_ENTRIES) fail(`Edited ZIP exceeds the ${MAX_ENTRIES} entry limit.`);
  if (offset+size+22 > MAX_FILE) fail(`Edited ZIP exceeds output limit of ${MAX_FILE} bytes.`);
  const footer = new DataView(new ArrayBuffer(22));
  footer.setUint32(0,0x06054b50,true);
  footer.setUint16(8,locals.length,true); footer.setUint16(10,locals.length,true);
  footer.setUint32(12,size,true); footer.setUint32(16,offset,true);
  const archive = new Uint8Array(await new Blob([...locals,...directory,footer]).arrayBuffer());
  const checked = manifest(archive);
  const rebuilt = unzipSync(archive);
  for (const item of checked.items) {
    const actual = rebuilt[item.name];
    checkData(actual,item);
    const expected = changes[item.name] ?? entries[item.name];
    if (expected.length !== actual.length || actual.some((v,i)=>v!==expected[i])) fail("ZIP output failed byte verification.");
  }
  return {
    blob: new Blob([archive], { type: "application/zip" }),
    bytes: archive.length,
    expandedBytes: expanded,
    changed: [...touched],
    unchanged: [...before].filter((name) => !touched.has(name)),
  };
}

// How much of one attached file reaches the model. The server accepts 44,000
// characters per message, so an ordinary script arrives whole; a longer file is
// sent head-first with the exact line and character range it is missing, and the
// next turn can ask for the range (nexusFiles re-reads the file with the new
// prompt, so the request is answered rather than ignored).
const LOADED_CHARS = 34000,
  LOADED_LINES = 2000;
function loadedSection(text, query) {
  const lines = text.split(/\r?\n/);
  const range = query.match(/\blines?\s+(\d+)(?:\s*[-–to]+\s*(\d+))?/i);
  const start = range ? Math.max(1, Number(range[1])) : 1;
  const cap = range?.[2] ? Number(range[2]) : lines.length;
  let result = "",
    last = start - 1;
  for (let n = start - 1; n < lines.length; n++) {
    if (n + 1 > cap) break;
    if (last + 1 - (start - 1) >= LOADED_LINES) break;
    if (result.length + lines[n].length + 1 > LOADED_CHARS) break;
    result += (result ? "\n" : "") + lines[n];
    last = n + 1;
  }
  const chars = result.length;
  return `[Lines ${start}-${Math.max(start, last)} of ${lines.length} loaded (${chars} of ${text.length} characters)${
    last < lines.length
      ? `; ask for lines ${last + 1}-${Math.min(lines.length, last + LOADED_LINES)} to continue`
      : ""
  }]\n${result}`;
}

function redact(text) {
  let index = 0;
  const images = [];
  const cleaned = text.replace(
    /data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)/gi,
    (_, mime, data) => {
      const clean = data.replace(/\s/g, ""),
        name = `embedded-image-${++index}`;
      images.push({
        name: `${name}.${mime.split("/")[1].replace("jpeg", "jpg")}`,
        data: clean,
        mime,
      });
      return `data:${mime};base64,[${name} omitted from HTML text; available separately]`;
    },
  );
  for (const image of images.slice(0, 4)) {
    if (image.data.length <= 1_400_000)
      window.nexusOutput({
        kind: "image",
        name: image.name,
        data: image.data,
        mime: image.mime,
      });
  }
  return cleaned;
}

const ARCHIVE_DB = "nexus-local-archives";
function archiveStore(mode) {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(ARCHIVE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("archives");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("archives", mode);
      resolve({ db, store: tx.objectStore("archives"), tx });
    };
  });
}
export async function saveLocalArchive(file, chat, next = null) {
  if (!chat) return false;
  try {
    const opened = await archiveStore("readwrite");
    if (!opened) return false;
    opened.store.put({ name: file.name, size: file.size, lastModified: file.lastModified, blob: file, next }, chat);
    await new Promise((resolve, reject) => {
      opened.tx.oncomplete = resolve;
      opened.tx.onerror = () => reject(opened.tx.error);
      opened.tx.onabort = () => reject(opened.tx.error);
    });
    opened.db.close();
    return true;
  } catch {
    return false;
  }
}
export async function loadLocalArchive(chat) {
  if (!chat) return null;
  try {
    const opened = await archiveStore("readonly");
    if (!opened) return null;
    const request = opened.store.get(chat);
    const record = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    opened.db.close();
    if (!record?.blob || record.size !== record.blob.size) return null;
    return {file:new File([record.blob], record.name, { type:"application/zip", lastModified:record.lastModified }), next:record.next};
  } catch {
    return null;
  }
}

export async function pythonArchiveMount(file, maxJsonChars = 100_000) {
  if (!file || file.size > MAX_FILE) fail(`ZIP size is ${file?.size || 0} bytes; maximum is ${MAX_FILE} bytes.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = manifest(bytes);
  const files = info.items.filter((entry) => entry.type === "file" && textExt.test(entry.name));
  const mounted = [];
  let jsonChars = 2;
  let omitted = 0;
  for (const item of files) {
    if (mounted.length >= 200 || item.size > 100_000) { omitted++; continue; }
    if(sensitive.test(item.name)||generated.test(item.name)){omitted++;continue;}
    const contents=extract(bytes,item);
    if (!contents || contents.length !== item.size) fail(`Could not safely extract ${item.name} for Python.`);
    const content=decode(contents); if(content===null){omitted++;continue;}
    const record = { name: item.name, content };
    const cost = new TextEncoder().encode(JSON.stringify(record)).length + (mounted.length ? 1 : 0);
    if (jsonChars + cost > maxJsonChars) { omitted++; continue; }
    mounted.push(record);
    jsonChars += cost;
  }
  return { files: mounted, totalTextFiles: files.length, omitted, expandedBytes: info.expanded };
}

const generated = /(?:^|\/)(?:dist|build|node_modules|\.next)\/|(?:\.min|[-.](?=[\w-]*\d)[\w-]{8,}|[.-][a-f\d]{8,}|[-.][\w-]{8}(?=\.(?:css|m?js)$))\.(?:css|m?js)$/i;
const crcTable = Array.from({length:256},(_,i)=>{
  for(let k=0;k<8;k++) i=(i>>>1)^((i&1)?0xedb88320:0);
  return i;
});
function extract(bytes,entry){
  const data=unzipSync(bytes,{filter:e=>e.name===entry.name})[entry.name];
  return checkData(data,entry);
}
function checkData(data,entry){
  if(!(data instanceof Uint8Array) || data.length!==entry.size) fail("Corrupt ZIP entry size.");
  let crc=-1;
  for(const b of data) crc=(crc>>>8)^crcTable[(crc^b)&255];
  if((~crc>>>0)!==entry.crc) fail("Corrupt ZIP entry checksum.");
  return data;
}
function decode(data){
  if(data.includes(0)) return null;
  try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data)}catch{return null}
}
function chunk(name,text,query,selector){
  if(text===null) return {local:true,text:`${name}: unsupported binary or non-UTF-8 text; content omitted.`};
  const range=query.match(/\b(?:chars?|characters?)\s+(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/i);
  const lines=query.match(/\blines?\s+(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/i);
  let start=range?Number(range[1])-1:0, end=range?.[2]?Number(range[2]):text.length;
  if(lines&&!range){
    for(let i=1;i<Number(lines[1]);i++){
      start=text.indexOf('\n',start)+1;
      if(!start) fail('Line range outside this entry.');
    }
    end=start;
    for(let i=Number(lines[1]);i<=Number(lines[2]||lines[1]);i++){
      end=text.indexOf('\n',end)+1;
      if(!end){end=text.length;break}
    }
  }
  if(start<0 || start>=text.length && (text.length||start) || end<=start && text.length) fail('Character range outside this entry.');
  end=Math.min(end,start+4000,text.length);
  if(end<text.length && /[\uD800-\uDBFF]/.test(text[end-1])) end--;
  if(text.length && end<=start) fail('Range splits a Unicode character.');
  const next=end<text.length?`read ${selector} characters ${end+1}-${Math.min(end+4000,text.length)}`:null;
  const complete=start===0 && end===text.length;
  const lineCount=complete?text.split('\n').length:0;
  const count=complete?` · Lines 1-${lineCount} of ${lineCount} loaded`:'';
  return {local:true,next,text:`${name} · ${complete?'complete':'partial'} · characters ${text.length?start+1:0}-${end} of ${text.length} (UTF-16; limit 4000)${count}${generated.test(name)?' · generated bundle':''}${next?`; continue: ${next}`:''}\n${text.slice(start,end)}`};
}
function listing(info,start=1,last=start+49,label='ZIP manifest'){
  const items=info.items, rows=[];
  if(start<1||last<start||start>Math.max(1,items.length)) fail('Requested entry range outside this ZIP.');
  let budget=7000;
  for(let i=start;i<=Math.min(items.length,last,start+49);i++){
    const x=items[i-1], row=`${i}. ${x.type} · ${x.size} B · ${x.name}${generated.test(x.name)?' [generated]':''}`;
    if(row.length+1>budget)break;
    budget-=row.length+1;rows.push(row);
  }
  const end=start+rows.length-1;
  const next=end<items.length?`list entries ${end+1}-${Math.min(items.length,end+50)}`:null;
  return {local:true,next,text:`${label}: ${items.length} entries (${items.filter(x=>x.type==='file').length} files); ${info.expanded} expanded bytes. Entries ${items.length?start:0}-${end}. Open by full path or entry number.${next?' Next: '+next:''}\n${rows.join('\n')}`};
}
export async function fullArchiveManifest(file, maxChars = 18000) {
  if (!file || file.size > MAX_FILE) fail(`File is ${file?.size || 0} bytes; maximum is ${MAX_FILE} bytes.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = manifest(bytes);
  const rows = info.items.map((item, index) => `${index + 1}. ${item.type} · ${item.size} B · ${item.name}${generated.test(item.name) ? ' [generated]' : ''}`);
  const text = `Complete ZIP manifest: ${info.items.length} entries (${info.items.filter(item => item.type === 'file').length} files); ${info.expanded} expanded bytes. Full entry list follows; use exact paths to read text files.\n${rows.join("\n")}`;
  if (text.length > maxChars) fail(`The complete ZIP manifest is ${text.length} characters; chat context limit is ${maxChars}. Narrow the archive or request local pages/search instead.`);
  return text;
}

export async function processLocalFile(file, query='', cursor=null) {
  if(!file)return {local:true,text:'ZIP not attached or unavailable. Re-attach the ZIP to this chat.'};
  if(/^(?:please )?(?:continue|next(?: page| chunk| range)?)[.! ]*$/i.test(query.trim())){
    if(!cursor)return {local:true,text:'No next range available. Request a manifest page or file by path.'};
    query=cursor;
  }
  if (file.size > MAX_FILE) fail(`File is ${file.size} bytes; maximum supported size is ${MAX_FILE} bytes.`);
  if (/\.zip$/i.test(file.name)) {
    const bytes = new Uint8Array(await file.arrayBuffer()),
      info = manifest(bytes);
    const files = info.items.filter((i) => i.type === "file");
    const entryList = info.items;
    const lower = query.toLowerCase();
    const group=lower.match(/\b(?:entries|files)\s+#?(\d+(?:\s*(?:,|and)\s*#?\d+)+)/);
    if(group){
      const ids=group[1].match(/\d+/g), results=[];
      for(const id of ids.slice(0,3)) results.push(await processLocalFile(file,`read entry ${id}`));
      return {local:true,text:results.map(r=>r.text).join("\n\n")+(ids.length>3?"\nFurther entries omitted due to size; request up to three at once.":""),next:results.find(r=>r.next)?.next};
    }
    const number = lower.match(/(?:\b(?:file|entry)\s*#?|^#)(\d+)\b/);
    const extension = lower.match(/\b(?:load|read|open|show)\s+(?:all\s+)?(?:the\s+)?\.?(css|js|tsx|jsx|html)\b(?![./])/ ) || lower.match(
      /\b(?:open|read|review|show|load|list)\s+(?:all\s+)?(?:the\s+)?\.?([a-z0-9]+)\s+files?\b/,
    );
    const pageRequest = lower.match(
      /\b(?:list|show|page|manifest|entries|contents)\b[^\n]{0,50}?(?:entries?\s*)?(\d+)\s*(?:-|–|to)\s*(\d+)/,
    );
    const searchRequest = lower.match(/\bsearch\s+(?:(?:in\s+)?(?:this\s+|the\s+)?(?:zip|archive|entries|paths)\s*)?(?:for\s+)?["'`]?([^"'`\n]{1,120})/i);
    const page = lower.match(/\bpage\s+(\d+)\b/);
    const wantsList = /\b(list|manifest|contents|entries|directory)\b/i.test(query)||page;
    const root=files[0]?.name.split('/')[0]+'/';
    const wrapped=files.every(f=>f.name.startsWith(root));
    const tokens=query.split(/[\s,`"'!]+/);
    const mentioned=path=>tokens.some(t=>t===path||t===path+'.')|| (path.includes(' ') && query.includes(path));
    const named=files.filter(i=>mentioned(i.name)||(wrapped && mentioned(i.name.slice(root.length))))
      .sort((a,b)=>b.name.length-a.name.length);
    const bases = files.filter((i) =>
      lower.split(/[\s,`"']+/).includes(i.name.split("/").at(-1).toLowerCase()),
    );
    if (searchRequest && !number && !named.length) {
      const term = searchRequest[1].trim().toLowerCase();
      const pathMatches = entryList.filter((entry) => entry.name.toLowerCase().includes(term));
      const contentMatches = [];
      for (const entry of files) {
        if (sensitive.test(entry.name)||generated.test(entry.name)||!textExt.test(entry.name) || entry.size > 2_000_000) continue;
        const extracted = extract(bytes,entry);
        if (!extracted || extracted.length !== entry.size) continue;
        const text=decode(extracted); if(text===null)continue;
        const index = text.toLowerCase().indexOf(term);
        if (index < 0) continue;
        const line = text.slice(0, index).split(/\r?\n/).length;
        const snippet = text.slice(Math.max(0, index - 100), Math.min(text.length, index + term.length + 160)).replace(/\s+/g, " ");
        contentMatches.push({ name: entry.name, line, snippet });
      }
      const rows=[...pathMatches.map(e=>`${entryList.indexOf(e)+1}. ${e.name} (${e.size} B)`), ...contentMatches.map(m=>`${m.name}:${m.line}: ${m.snippet}`)];
      let text=`ZIP search: ${pathMatches.length} path matches, ${contentMatches.length} source snippets (generated, binary and >2 MB entries excluded from content search).`;
      for(const row of rows){if(text.length+row.length>9000){text+='\n[More results omitted for size; narrow the search.]';break}text+='\n'+row}
      return {local:true,text};
    }
    if (wantsList && !number && (!named.length || named.some(x=>/\.zip$/i.test(x.name)))) {
      const nestedArchive = named.find((entry) => /\.zip$/i.test(entry.name));
      if (nestedArchive) {
        const nestedBytes = extract(bytes,nestedArchive);
        if (!nestedBytes) fail(`Could not open nested archive ${nestedArchive.name}.`);
        const nestedInfo = manifest(new Uint8Array(nestedBytes));
        const totalExpanded = info.expanded + nestedInfo.expanded;
        if (totalExpanded > MAX_EXPANDED) fail(`Outer and nested ZIPs expand to ${totalExpanded} bytes combined; limit is ${MAX_EXPANDED} bytes.`);
        const result=listing(nestedInfo,Number(pageRequest?.[1]||1),Number(pageRequest?.[2])||undefined,`Nested ZIP manifest: ${nestedArchive.name}`);
        if(result.next) result.next=`${result.next} ${nestedArchive.name}`;
        return result;
      }
      return listing(info,page?1+50*(Number(page[1])-1):Number(pageRequest?.[1]||1),Number(pageRequest?.[2])||undefined);
    }
    if (!number && !extension && named.length>1 && !query.includes("!")) {
      const results=[];
      for(const entry of named.slice(0,3))results.push(await processLocalFile(file,`read entry ${entryList.indexOf(entry)+1}`));
      return {local:true,text:results.map(r=>r.text).join("\n\n")+(named.length>3?"\nFurther entries omitted due to size; request up to three at once.":""),next:results.find(r=>r.next)?.next};
    }
    if (!number && !extension && !named.length && bases.length > 1)
      return {
        local: true,
        text:
          "Ambiguous name. Choose a full path: " +
          bases.map((x) => x.name).join(", ").slice(0,7000),
      };
    const exact = extension && !number && !named.length
      ? null
      : number
        ? entryList[Number(number[1]) - 1]
        : named[0] || bases[0];
    if (number && !exact)
      fail(`Choose an entry number from 1 to ${entryList.length}.`);
    if (exact?.type === "directory")
      fail(`Entry ${exact.name} is a directory; choose a file path inside it.`);
    if (exact) {
      const requestedNestedPath = query.match(/\.zip\s*!\s*([^\s"'`]+)/i)?.[1]?.replace(/^\//, "");
      if(sensitive.test(exact.name)) return {local:true,text:`${exact.name}: sensitive content omitted.`};
      if(!textExt.test(exact.name)&&! /\.(?:zip|png|jpe?g|webp|gif)$/i.test(exact.name))return {local:true,text:`${exact.name}: unsupported binary; content omitted.`};
      const content=extract(bytes,exact);
      if (/\.zip$/i.test(exact.name)) {
        if (!content || content.length !== exact.size)
          fail("Nested ZIP entry is corrupt or has an inconsistent size.");
        if (!requestedNestedPath)
          fail(`“${exact.name}” is a nested ZIP. To inspect it, request an entry as ${exact.name}!path/inside.zip, or ask to list its contents.`);
        const nestedBytes = new Uint8Array(content), nestedInfo = manifest(nestedBytes);
        const totalExpanded = info.expanded + nestedInfo.expanded;
        if (totalExpanded > MAX_EXPANDED) fail(`Outer and nested ZIPs expand to ${totalExpanded} bytes combined; limit is ${MAX_EXPANDED} bytes.`);
        const nestedPath = safeEntryName(requestedNestedPath);
        const nestedEntry = nestedInfo.items.find((item) => item.name === nestedPath && item.type === "file");
        if (!nestedEntry) fail(`Entry ${nestedPath} was not found inside ${exact.name}.`);
        if (/\.zip$/i.test(nestedPath)) fail("Nested ZIP access is limited to one level.");
        const path=`${exact.name}!${nestedPath}`;
        if(sensitive.test(nestedPath)||!textExt.test(nestedPath))return {local:true,text:`${path}: unsupported binary or sensitive content omitted.`};
        return chunk(path,decode(extract(nestedBytes,nestedEntry)),query,path);
      }
      if (!content || content.length !== exact.size)
        fail("ZIP entry is corrupt or uses unsupported compression.");
      const basename = exact.name.split("/").at(-1);
      if (/\.(png|jpe?g|webp|gif)$/i.test(exact.name)) {
        const ext = exact.name.split(".").pop().toLowerCase();
        const mime =
          ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
        window.nexusOutput({
          name: basename,
          blob: new Blob([content], { type: mime }),
          kind: "image",
          mime,
        });
        return {
          text: `Extracted image ${exact.name} (${exact.size} bytes). It is shown inline and available to download. To analyze its visual contents, attach the extracted image directly to an image-capable chat.`,
          local: true,
        };
      }
      return chunk(exact.name,decode(content),query,`entry ${entryList.indexOf(exact)+1}`);
    }
    if(!extension && /(?:^|[\s`"'])(?:[\w.-]+\/)+[\w.-]+|\b(?:open|read|load|show)\s+[^\s]+\.\w+\b/i.test(query))return {local:true,text:`ZIP path not found: ${query.match(/(?:open|read|load|show)\s+([^\s]+)/i)?.[1] || 'requested path'}. Use the exact manifest path or entry number.`};
    const ui=/\b(ui|ux|interface|frontend|front.end|layout|styling|styles?|css|design)\b/i.test(query);
    const review=/\b(review|analyze|inspect)\b/i.test(query);
    const key=ui?/(^|\/)(?:workspace|index|layout|page|app|main|nexus|globals?|styles?|next\.config)\.(?:html|[jt]sx?|mjs|css)$/i:/(^|\/)(?:readme(?:\.\w+)?|package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|(?:app|main|index|server|page)\.\w+)$/i;
    const candidates=files.filter(f=>extension?f.name.toLowerCase().endsWith('.'+extension[1]):(ui||review)&&key.test(f.name)&&(!ui||!/(?:^|\/)(?:db|api|server)\//i.test(f.name)));
    if(ui&&!extension)candidates.sort((a,b)=>Number(!/\.html$/.test(a.name))-Number(!/\.html$/.test(b.name)));
    const selected = new Set(),
      omitted = [];
    let remaining = 10000, labels=3000;
    for (const f of candidates) {
      if (
        generated.test(f.name) || sensitive.test(f.name) || selected.size >= 10 || labels < f.name.length ||
        remaining < 300 ||
        f.size > 2000000 ||
        (!textExt.test(f.name) && !/(^|\/)readme$/i.test(f.name))
      ) {
        omitted.push(f.name);
        continue;
      }
      labels-=f.name.length;
      selected.add(f.name);
      remaining -= Math.min(f.size, extension ? 6000 : 3000);
    }
    const sections=[];
    let sectionNext;
    remaining=10000;
    for(const name of selected){
      const entry=files.find(f=>f.name===name);
      const limit=Math.min(remaining,extension?4000:3000);
      const result=chunk(name,decode(extract(bytes,entry)),`characters 1-${limit}`,`entry ${entryList.indexOf(entry)+1}`);
      sectionNext ||= result.next; sections.push(result.text); remaining-=Math.min(entry.size,limit);
    }
    const result=listing(info);
    if(extension && sectionNext)result.next=sectionNext;
    const hints=files.filter(f=>!generated.test(f.name)&&textExt.test(f.name)&&!sensitive.test(f.name)&&!result.text.includes(' · '+f.name)).map(f=>`${entryList.indexOf(f)+1}. ${f.name}`);
    const paths=[];let left=4000;
    for(const row of hints){if(row.length+1>left)break;paths.push(row);left-=row.length+1}
    if(paths.length && ui)result.text+='\nAdditional source paths:\n'+paths.join('\n');
    if(omitted.length)result.text+='\nOmitted from automatic previews: '+omitted.join(', ').slice(0,2200)+' (generated, unsupported or size limits; request individual entries for bounded reads).';
    result.text+='\n'+sections.join('\n\n');
    return result;
  }
  let text;
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await import("/assets/pdf-gh-BrLFn.js");
    const worker = await import("/assets/pdf.worker.min-ocdtAcA3.js");
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    const document = await pdf.getDocument({
      data: await file.arrayBuffer(),
      isEvalSupported: false,
    }).promise;
    try {
      const pages = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
        const page = await document.getPage(pageNumber);
        pages.push(
          (await page.getTextContent()).items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" "),
        );
      }
      text = pages.join("\\n");
    } finally {
      await document.destroy();
    }
  } else if (/\.docx$/i.test(file.name)) {
    const mammoth = await import("/assets/index-OKgqXG-c.js");
    text = (
      await mammoth.i.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    ).value;
  } else if (textExt.test(file.name)) text = await file.text();
  else
    fail(
      "This file type cannot be processed locally. Text, PDF, DOCX and ZIP files up to 50 MB are local; audio/video and other formats must be 5 MB or smaller or supplied as a public direct URL.",
    );
  if (/\.html?$/i.test(file.name)) text = redact(text);
  if (/\.ipynb$/i.test(file.name))
    text = JSON.parse(text)
      .cells.map((c) =>
        Array.isArray(c.source) ? c.source.join("") : c.source,
      )
      .join("\n");
  return { text: loadedSection(text, query), local: true };
}

// This is deliberately not the natural-language selector: a model-supplied path
// must never be interpreted as a command, basename match, search or range.
export async function readExactEntry(file, path, start = 1) {
  if (!file || file.size > MAX_FILE) fail("Missing or oversized ZIP; attach a smaller archive.");
  if (!Number.isSafeInteger(start) || start < 1) fail("Invalid character offset.");
  safeEntryName(path);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const {items} = manifest(bytes);
  const index = items.findIndex(item=>item.name === path && item.type === "file");
  if (index < 0) return `ZIP path not found: ${path}. Choose an exact file path.`;
  if (sensitive.test(path)) return `${path}: sensitive content omitted.`;
  if (!textExt.test(path)) return `${path}: unsupported binary or file type.`;
  return chunk(path,decode(extract(bytes,items[index])),`characters ${start}`,`entry ${index+1}`).text;
}
