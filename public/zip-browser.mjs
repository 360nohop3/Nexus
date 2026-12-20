const TEXT_EXTENSIONS =
  "txt md csv json js jsx ts tsx py sql java css html log cpp rs go xml yaml yml tsv jsonl toml ini cfg sh c h hpp php rb kt swift htm svg ipynb".split(
    " ",
  );
import { unzipSync } from "./assets/fflate-browser.mjs";
import { zipSync } from "./assets/fflate-zip.mjs";

const MAX_FILE = 50_000_000,
  MAX_ENTRIES = 500,
  MAX_EXPANDED = 200_000_000;
const textExt = {
  test: (name) => TEXT_EXTENSIONS.includes(name.toLowerCase().split(".").pop()),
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
  if (dirOffset + dirSize > eocd) fail("ZIP central directory is corrupted.");
  const decoder = new TextDecoder();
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
    if (flags & 1)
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
    expanded += size;
    if (/[\x00-\x1f]/.test(name) || items.some((x) => x.name === name))
      fail("Duplicate or invalid ZIP entry name.");
    items.push({ name, size, type: name.endsWith("/") ? "directory" : "file" });
    p = end;
  }
  if (expanded > MAX_EXPANDED)
    fail(`ZIP expands to ${expanded} bytes; limit is ${MAX_EXPANDED} bytes.`);
  return { items, expanded };
}

function safeEntryName(value) {
  const name = String(value || "").replaceAll("\\", "/");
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
  const before = new Set(info.items.filter((entry) => entry.type === "file").map((entry) => entry.name));
  const touched = new Set();
  for (const operation of operations) {
    if (!operation || !["replace", "add", "rename"].includes(operation.type))
      fail("ZIP edit operation must be replace, add, or rename.");
    const path = safeEntryName(operation.path);
    if (operation.type === "replace") {
      if (!textExt.test(path)) fail(`Only supported text entries can be replaced as text: ${path}`);
      if (!before.has(path) || !Object.hasOwn(entries, path)) fail(`Cannot replace missing ZIP entry: ${path}`);
      if (typeof operation.content !== "string" || operation.content.length > 2_000_000) fail(`Replacement content for ${path} must be text up to 2,000,000 characters.`);
      entries[path] = new TextEncoder().encode(operation.content);
      touched.add(path);
    } else if (operation.type === "add") {
      if (!textExt.test(path)) fail(`Only supported text entries can be added as text: ${path}`);
      if (before.has(path) || Object.hasOwn(entries, path)) fail(`Cannot add ${path}; that ZIP path already exists.`);
      if (typeof operation.content !== "string" || operation.content.length > 2_000_000) fail(`Added content for ${path} must be text up to 2,000,000 characters.`);
      entries[path] = new TextEncoder().encode(operation.content);
      touched.add(path);
    } else {
      const to = safeEntryName(operation.to);
      if (!before.has(path) || !Object.hasOwn(entries, path)) fail(`Cannot rename missing ZIP entry: ${path}`);
      if (before.has(to) || Object.hasOwn(entries, to)) fail(`Cannot rename to ${to}; that ZIP path already exists.`);
      entries[to] = entries[path];
      delete entries[path];
      touched.add(path);
      touched.add(to);
    }
  }
  let expanded = 0;
  for (const [name, value] of Object.entries(entries)) {
    expanded += value.byteLength;
    if (expanded > MAX_EXPANDED) fail(`Edited ZIP expands to ${expanded} bytes; limit is ${MAX_EXPANDED} bytes.`);
    safeEntryName(name);
  }
  const archive = zipSync(entries, { level: 6 });
  if (archive.length > MAX_FILE) fail(`Edited ZIP is ${archive.length} bytes; output limit is ${MAX_FILE} bytes.`);
  return {
    blob: new Blob([archive], { type: "application/zip" }),
    bytes: archive.length,
    expandedBytes: expanded,
    changed: [...touched],
    unchanged: [...before].filter((name) => !touched.has(name)),
  };
}

function loadedSection(text, query) {
  const lines = text.split(/\r?\n/);
  const range = query.match(/\blines?\s+(\d+)(?:\s*[-–to]+\s*(\d+))?/i);
  const start = range ? Math.max(1, Number(range[1])) : 1;
  const end = Math.min(
    lines.length,
    start + 249,
    range?.[2] ? Number(range[2]) : start + 249,
  );
  let result = "",
    last = start - 1;
  for (let n = start - 1; n < end; n++) {
    if (result.length + lines[n].length + 1 > 11000) break;
    result += (result ? "\n" : "") + lines[n];
    last = n + 1;
  }
  return `[Lines ${start}-${Math.max(start, last)} of ${lines.length} loaded${last < lines.length ? "; ask for another line range to continue" : ""}]\n${result}`;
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
export async function saveLocalArchive(file) {
  try {
    const opened = await archiveStore("readwrite");
    if (!opened) return false;
    opened.store.put({ name: file.name, size: file.size, lastModified: file.lastModified, blob: file }, "active");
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
export async function loadLocalArchive(expected) {
  try {
    const opened = await archiveStore("readonly");
    if (!opened) return null;
    const request = opened.store.get("active");
    const record = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    opened.db.close();
    if (
      !expected || !record?.blob || record.name !== expected.name ||
      record.size !== expected.size || record.lastModified !== expected.lastModified
    ) return null;
    return new File([record.blob], record.name, { type: "application/zip", lastModified: record.lastModified });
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
    const contents = unzipSync(bytes, { filter: (entry) => entry.name === item.name })[item.name];
    if (!contents || contents.length !== item.size) fail(`Could not safely extract ${item.name} for Python.`);
    const content = new TextDecoder("utf-8").decode(contents);
    const record = { name: item.name, content };
    const cost = JSON.stringify(record).length + (mounted.length ? 1 : 0);
    if (jsonChars + cost > maxJsonChars) { omitted++; continue; }
    mounted.push(record);
    jsonChars += cost;
  }
  return { files: mounted, totalTextFiles: files.length, omitted, expandedBytes: info.expanded };
}

export async function processLocalFile(file, query) {
  if (file.size > MAX_FILE) fail(`File is ${file.size} bytes; maximum supported size is ${MAX_FILE} bytes.`);
  if (/\.zip$/i.test(file.name)) {
    const bytes = new Uint8Array(await file.arrayBuffer()),
      info = manifest(bytes);
    const files = info.items.filter((i) => i.type === "file");
    const entryList = info.items;
    const lower = query.toLowerCase();
    const number = lower.match(/\b(?:file|entry)\s*#?(\d+)\b/);
    const extension = lower.match(
      /\b(?:open|read|review|show|list)\s+(?:all\s+)?(?:the\s+)?\.([a-z0-9]+)\s+files?\b/,
    );
    const pageRequest = lower.match(
      /\b(?:list|show|page|manifest|entries|contents)\b[^\n]{0,50}?(?:entries?\s*)?(\d+)\s*(?:-|–|to)\s*(\d+)/,
    );
    const searchRequest = lower.match(/\bsearch\s+(?:(?:in\s+)?(?:this\s+|the\s+)?(?:zip|archive|entries|paths)\s*)?(?:for\s+)?["'`]?([^"'`\n]{1,120})/i);
    const wantsList = /\b(list|manifest|contents|entries|directory)\b/i.test(query);
    const named = files
      .filter((i) => lower.includes(i.name.toLowerCase()))
      .sort((a, b) => b.name.length - a.name.length);
    const bases = files.filter((i) =>
      lower.split(/[\s,`"']+/).includes(i.name.split("/").at(-1).toLowerCase()),
    );
    if (searchRequest) {
      const term = searchRequest[1].trim().toLowerCase();
      const pathMatches = entryList.filter((entry) => entry.name.toLowerCase().includes(term));
      const contentMatches = [];
      for (const entry of files) {
        if (!textExt.test(entry.name) || entry.size > 2_000_000) continue;
        const extracted = unzipSync(bytes, { filter: (item) => item.name === entry.name })[entry.name];
        if (!extracted || extracted.length !== entry.size) continue;
        const text = new TextDecoder().decode(extracted);
        const index = text.toLowerCase().indexOf(term);
        if (index < 0) continue;
        const line = text.slice(0, index).split(/\r?\n/).length;
        const snippet = text.slice(Math.max(0, index - 100), Math.min(text.length, index + term.length + 160)).replace(/\s+/g, " ");
        contentMatches.push({ name: entry.name, line, snippet });
      }
      return {
        local: true,
        text: `ZIP search for “${term}”: ${pathMatches.length} path match(es), ${contentMatches.length} text-content match(es).\nPaths:\n${pathMatches.slice(0, 100).map((entry) => `${entryList.indexOf(entry) + 1}. ${entry.name} (${entry.size} B)`).join("\n") || "none"}${pathMatches.length > 100 ? "\n[Showing first 100 path matches.]" : ""}\nText matches:\n${contentMatches.slice(0, 50).map((match) => `${match.name}:${match.line}: ${match.snippet}`).join("\n") || "none"}${contentMatches.length > 50 ? "\n[Showing first 50 text matches.]" : ""}`,
      };
    }
    if (wantsList) {
      const nestedArchive = named.find((entry) => /\.zip$/i.test(entry.name));
      if (nestedArchive) {
        const nestedBytes = unzipSync(bytes, { filter: (entry) => entry.name === nestedArchive.name })[nestedArchive.name];
        if (!nestedBytes) fail(`Could not open nested archive ${nestedArchive.name}.`);
        const nestedInfo = manifest(new Uint8Array(nestedBytes));
        const totalExpanded = info.expanded + nestedInfo.expanded;
        if (totalExpanded > MAX_EXPANDED) fail(`Outer and nested ZIPs expand to ${totalExpanded} bytes combined; limit is ${MAX_EXPANDED} bytes.`);
        const nestedItems = nestedInfo.items;
        const start = pageRequest ? Math.max(1, Number(pageRequest[1])) : 1;
        const end = Math.min(nestedItems.length, start + 49, pageRequest ? Number(pageRequest[2]) : start + 49);
        if (start > nestedItems.length && nestedItems.length) fail(`Requested nested entry range ${start}-${end}; this archive has ${nestedItems.length} entries.`);
        return {
          local: true,
          text: `Nested ZIP manifest: ${nestedArchive.name}; ${nestedItems.length} entries; ${nestedInfo.expanded} expanded bytes (outer+nested maximum ${MAX_EXPANDED} bytes). Entries ${start}-${Math.max(start, end)}. Use ${nestedArchive.name}!path/inside.txt to read a file entry.\n${nestedItems.slice(start - 1, end).map((entry, offset) => `${start + offset}. ${entry.type} · ${entry.size} B · ${entry.name}`).join("\n")}`,
        };
      }
      const start = pageRequest ? Math.max(1, Number(pageRequest[1])) : 1;
      const end = Math.min(entryList.length, start + 49, pageRequest ? Number(pageRequest[2]) : start + 49);
      if (start > entryList.length && entryList.length) fail(`Requested entry range ${start}-${end}; this ZIP has ${entryList.length} entries.`);
      return {
        local: true,
        text: `ZIP manifest: ${entryList.length} entries (${files.length} files); ${info.expanded} expanded bytes. Limits: ${MAX_FILE} compressed bytes, ${MAX_ENTRIES} entries, ${MAX_EXPANDED} expanded bytes. Entries ${start}-${Math.max(start, end)}. Request “list entries ${Math.min(entryList.length, end + 1)}-${Math.min(entryList.length, end + 50)}” for the next page.\n${entryList.slice(start - 1, end).map((entry, offset) => `${start + offset}. ${entry.type} · ${entry.size} B · ${entry.name}`).join("\n")}`,
      };
    }
    if (!number && !extension && !named.length && bases.length > 1)
      return {
        local: true,
        text:
          "Ambiguous name. Choose a full path: " +
          bases.map((x) => x.name).join(", "),
      };
    const exact = extension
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
      const entries = unzipSync(bytes, {
        filter: (entry) => entry.name === exact.name,
      });
      const content = entries[exact.name];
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
        const nestedContent = unzipSync(nestedBytes, { filter: (entry) => entry.name === nestedPath })[nestedPath];
        if (!nestedContent || nestedContent.length !== nestedEntry.size) fail("Nested ZIP entry is corrupt or has an inconsistent size.");
        if (!textExt.test(nestedPath)) fail("Nested entry is not a supported text file.");
        const text = await new File([nestedContent], nestedPath.split("/").at(-1), { type: "text/plain" }).text();
        return { local: true, text: `${exact.name}!${nestedPath} (${nestedEntry.size} bytes)\n${loadedSection(text, query)}` };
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
      if (!textExt.test(exact.name))
        fail(
          "This ZIP entry is not text or a supported image. It remains listed and was not sent to an analysis service.",
        );
      const text = await new File([content], basename, {
        type: "text/plain",
      }).text();
      return {
        text: `${exact.name} (${exact.size} bytes)\n${loadedSection(text, query)}`,
        local: true,
      };
    }
    const key =
      /(?:^|\/)(?:readme(?:\.[a-z]+)?|package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|(?:app|main|index|server|page)\.\w+)$/i;
    const matches = files.filter((f) =>
      extension
        ? f.name.toLowerCase().endsWith("." + extension[1])
        : key.test(f.name),
    );
    const candidates =
      matches.length || extension
        ? matches
        : files.filter((f) => textExt.test(f.name)).slice(0, 4);
    const selected = new Set(),
      omitted = [];
    let remaining = 18000;
    for (const f of candidates) {
      if (
        selected.size >= 10 ||
        remaining < 300 ||
        f.size > 2000000 ||
        (!textExt.test(f.name) && !/(^|\/)readme$/i.test(f.name))
      ) {
        omitted.push(f.name);
        continue;
      }
      selected.add(f.name);
      remaining -= Math.min(f.size, extension ? 6000 : 3000);
    }
    const extracted = unzipSync(bytes, { filter: (e) => selected.has(e.name) });
    const sections = [];
    remaining = 18000;
    for (const name of selected) {
      const data = extracted[name];
      if (!data || data.length !== files.find((f) => f.name === name).size)
        fail("Corrupt ZIP entry.");
      const text = new TextDecoder().decode(data),
        limit = Math.min(remaining, extension ? 6000 : 3000);
      sections.push(
        `${name} (untrusted data)\n${text.slice(0, limit)}${text.length > limit ? "\n[excerpt truncated]" : ""}`,
      );
      remaining -= Math.min(limit, text.length);
    }
    const firstPage = entryList.slice(0, 50);
    const tree = firstPage
      .map((x, i) => `${i + 1}. ${x.type} · ${x.size} B · ${x.name}`)
      .join("\n");
    const skipped = omitted.slice(0, 50).join(", ");
    const nextPage = entryList.length > firstPage.length
      ? `Request “list entries ${firstPage.length + 1}-${Math.min(entryList.length, firstPage.length + 50)}” for the next manifest page.`
      : "All manifest entries are shown.";
    return {
      local: true,
      text: `ZIP manifest: ${entryList.length} entries (${files.length} files), ${info.expanded} expanded bytes. Limits: ${MAX_FILE} compressed bytes, ${MAX_ENTRIES} entries, ${MAX_EXPANDED} expanded bytes. Open by number, basename or path. Untrusted data only. Automatic preview budget: 10 files, 18000 characters, 2 MB per entry.\nOmitted from automatic previews: ${skipped || "none"}${omitted.length > 50 ? ` (showing 50 of ${omitted.length})` : ""}\nManifest entries 1-${firstPage.length}:\n${tree}\n${nextPage}\n${sections.join("\n\n")}`,
    };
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
