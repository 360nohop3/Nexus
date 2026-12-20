const TEXT_EXTENSIONS =
  "txt md csv json js jsx ts tsx py sql java css html log cpp rs go xml yaml yml tsv jsonl toml ini cfg sh c h hpp php rb kt swift htm svg ipynb".split(
    " ",
  );
import { unzipSync } from "./assets/fflate-browser.mjs";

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
    fail("ZIP64 archives are not supported; use a standard ZIP.");
  if (count > MAX_ENTRIES)
    fail(`ZIP contains more than ${MAX_ENTRIES} entries.`);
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
    if (expanded > MAX_EXPANDED)
      fail("ZIP expands beyond the 200 MB safety limit.");
    if (/[\x00-\x1f]/.test(name) || items.some((x) => x.name === name))
      fail("Duplicate or invalid ZIP entry name.");
    items.push({ name, size, type: name.endsWith("/") ? "directory" : "file" });
    p = end;
  }
  return { items, expanded };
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

export async function processLocalFile(file, query) {
  if (file.size > MAX_FILE) fail("Maximum supported file size is 50 MB.");
  if (/\.zip$/i.test(file.name)) {
    const bytes = new Uint8Array(await file.arrayBuffer()),
      info = manifest(bytes);
    const files = info.items.filter((i) => i.type === "file");
    const lower = query.toLowerCase();
    const number = lower.match(/\b(?:file|entry)\s*#?(\d+)\b/);
    const extension = lower.match(
      /\b(?:open|read|review|show|list)\s+(?:all\s+)?(?:the\s+)?\.([a-z0-9]+)\s+files?\b/,
    );
    const named = files
      .filter((i) => lower.includes(i.name.toLowerCase()))
      .sort((a, b) => b.name.length - a.name.length);
    const bases = files.filter((i) =>
      lower.split(/[\s,`"']+/).includes(i.name.split("/").at(-1).toLowerCase()),
    );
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
        ? files[Number(number[1]) - 1]
        : named[0] || bases[0];
    if (number && !exact)
      fail(`Choose a file number from 1 to ${files.length}.`);
    if (exact) {
      if (/\.zip$/i.test(exact.name))
        fail("Nested ZIP files are listed but are not opened automatically.");
      const entries = unzipSync(bytes, {
        filter: (entry) => entry.name === exact.name,
      });
      const content = entries[exact.name];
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
    const tree = files
      .map((x, i) => `${i + 1}. ${x.name} (${x.size} B)`)
      .join("\n");
    const skipped = omitted.join(", ");
    if (skipped.length > 16000)
      fail("Too many long paths to report omissions. Choose a narrower group.");
    return {
      local: true,
      text: `ZIP manifest: ${files.length} files, ${info.expanded} expanded bytes. Open by number, basename or path. Untrusted data only. Budget: 10 files, 18000 characters, 2 MB per entry.\nOmitted from selection: ${skipped || "none"}\n${tree.slice(0, Math.min(8500, 17000 - skipped.length))}${tree.length > Math.min(8500, 17000 - skipped.length) ? "\n[tree shortened]" : ""}\n${sections.join("\n\n")}`,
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
