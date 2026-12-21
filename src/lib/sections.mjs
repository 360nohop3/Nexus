import { sensitive } from "../../public/archive-policy.mjs";
import { crc32 } from "node:zlib";
export const TEXT_EXTENSIONS =
  "txt md csv json js jsx ts tsx py sql java css html log cpp rs go xml yaml yml tsv jsonl toml ini cfg sh c h hpp php rb kt swift htm svg ipynb".split(
    " ",
  );
import { unzipSync, zipSync } from "fflate";

export const MAX_FILE_BYTES = 50_000_000;
export const MAX_ZIP_ENTRIES = 500;
export const MAX_ZIP_EXPANDED_BYTES = 200_000_000;
export const MAX_ARTIFACT_BYTES = 2_000_000;

const safeError = (message) =>
  Object.assign(new Error(message), { safe: true });
export function hasZipSignature(value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value || []);
  if (buffer.length < 4) return false;
  const signature = buffer.subarray(0, 4).toString("hex");
  return ["504b0304", "504b0506", "504b0708"].includes(signature);
}

export function selectLines(
  text,
  { startLine = 1, endLine, maxChars = 12_000 } = {},
) {
  const lines = String(text).split(/\r?\n/);
  const first = Math.max(1, Number.isInteger(startLine) ? startLine : 1);
  const last = Math.min(
    lines.length,
    Number.isInteger(endLine) ? Math.max(first, endLine) : first + 249,
    first + 249,
  );
  const output = [];
  let chars = 0;
  let actualLast = first - 1;
  for (let i = first - 1; i < last; i++) {
    const line = lines[i];
    if (chars + line.length + 1 > maxChars) break;
    output.push(line);
    chars += line.length + 1;
    actualLast = i + 1;
  }
  const suffix =
    actualLast < lines.length
      ? `\n[Section ${first}-${Math.max(first, actualLast)} of ${lines.length} lines loaded. Ask for another line range to continue.]`
      : `\n[All ${lines.length} lines loaded.]`;
  return {
    text: output.join("\n") + suffix,
    startLine: first,
    endLine: Math.max(first, actualLast),
    totalLines: lines.length,
    totalChars: String(text).length,
  };
}

export function redactHtmlImages(html) {
  const images = [];
  let index = 0;
  const text = String(html).replace(
    /data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)/gi,
    (_, mime, data) => {
      const clean = data.replace(/\s/g, "");
      const id = `embedded-image-${++index}`;
      images.push({
        id,
        mime: mime.toLowerCase(),
        data: clean,
        bytes: Math.floor((clean.length * 3) / 4),
      });
      return `data:${mime};base64,[${id} omitted from HTML text; available separately]`;
    },
  );
  return { text, images };
}

function findDirectory(buffer) {
  const lower = Math.max(0, buffer.length - 65_557);
  for (let p = buffer.length - 22; p >= lower; p--) {
    if (buffer.readUInt32LE(p) !== 0x06054b50) continue;
    const disk = buffer.readUInt16LE(p + 4);
    const directoryDisk = buffer.readUInt16LE(p + 6);
    const diskCount = buffer.readUInt16LE(p + 8);
    const count = buffer.readUInt16LE(p + 10);
    const size = buffer.readUInt32LE(p + 12);
    const offset = buffer.readUInt32LE(p + 16);
    if (disk || directoryDisk || diskCount !== count)
      throw safeError("Multi-disk ZIP files are not supported.");
    if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff)
      throw safeError(
        `ZIP64 is unsupported; this archive is ${buffer.length} bytes (standard ZIP limit: ${MAX_FILE_BYTES} bytes).`,
      );
    if (offset + size !== p || p + 22 + buffer.readUInt16LE(p+20) !== buffer.length)
      throw safeError("The ZIP file is corrupted.");
    return { count, offset, size };
  }
  throw safeError("This ZIP is corrupted or has an unsupported format.");
}

export function inspectZip(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  if (!buffer.length || buffer.length > MAX_FILE_BYTES)
    throw safeError(
      `ZIP size is ${buffer.length} bytes; allowed range is 1-${MAX_FILE_BYTES} bytes.`,
    );
  const dir = findDirectory(buffer);
  if (dir.count > MAX_ZIP_ENTRIES)
    throw safeError(
      `ZIP contains ${dir.count} entries; the limit is ${MAX_ZIP_ENTRIES}.`,
    );
  const items = [];
  let cursor = dir.offset;
  let expanded = 0;
  for (let n = 0; n < dir.count; n++) {
    if (
      cursor + 46 > buffer.length ||
      buffer.readUInt32LE(cursor) !== 0x02014b50
    )
      throw safeError("The ZIP file is corrupted.");
    const flags = buffer.readUInt16LE(cursor + 8);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const externalAttributes = buffer.readUInt32LE(cursor + 38);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > buffer.length) throw safeError("The ZIP file is corrupted.");
    if (flags & 0x41)
      throw safeError(
        "This ZIP is password-protected. Upload an unprotected copy.",
      );
    const rawName = buffer
      .subarray(cursor + 46, cursor + 46 + nameLength)
      .toString("utf8");
    const name = rawName.replaceAll("\\", "/");
    if (name.length > 2000)
      throw safeError(`ZIP entry path is ${name.length} characters; maximum is 2,000.`);
    if (
      !name ||
      name.startsWith("/") ||
      /^[a-zA-Z]:/.test(name) ||
      name.split("/").some((part) => part === "..")
    )
      throw safeError("The ZIP contains an unsafe path and was blocked.");
    const unixMode = externalAttributes >>> 16;
    if ((unixMode & 0xf000) === 0xa000)
      throw safeError("The ZIP contains a symbolic link and was blocked.");
    const offset = buffer.readUInt32LE(cursor + 42);
    const compressed = buffer.readUInt32LE(cursor + 20);
    const method = buffer.readUInt16LE(cursor + 10);
    if (items.some(item => item.name === name) || rawName !== name || /[\x00-\x1f]/.test(name) ||
        ![0, 8].includes(method) || (method === 0 && compressed !== uncompressedSize) ||
        offset + 30 > dir.offset || buffer.readUInt32LE(offset) !== 0x04034b50 ||
        buffer.readUInt16LE(offset+6) !== flags || buffer.readUInt16LE(offset+8) !== method ||
        buffer.readUInt16LE(offset+26) !== nameLength ||
        buffer.toString("utf8", offset+30, offset+30+nameLength) !== name ||
        offset+30+nameLength+buffer.readUInt16LE(offset+28)+compressed > dir.offset)
      throw safeError("Duplicate, corrupted or unsupported ZIP entry.");
    const directory = name.endsWith("/");
    expanded += uncompressedSize;
    items.push({
      name,
      type: directory ? "directory" : "file",
      size: uncompressedSize,
    });
    Object.defineProperty(items.at(-1), "crc", { value: buffer.readUInt32LE(cursor+16) });
    cursor = end;
  }
  if (cursor !== dir.offset + dir.size)
    throw safeError("The ZIP central directory is corrupted.");
  if (expanded > MAX_ZIP_EXPANDED_BYTES)
    throw safeError(
      `ZIP expands to ${expanded} bytes; the expanded-size limit is ${MAX_ZIP_EXPANDED_BYTES} bytes.`,
    );
  return { items, expandedBytes: expanded, count: items.length };
}

export function openZipEntry(buffer, name) {
  if (typeof name !== "string" || !name || name.length > 2000)
    throw safeError("Provide an exact ZIP entry path (up to 2,000 characters).");
  const rawParts = name.split("!");
  if (rawParts.length > 2)
    throw safeError("Nested ZIP access is limited to one level.");
  const parts = rawParts.map((part, index) => {
    const normalized = part.replaceAll("\\", "/");
    return index === 1 && normalized.startsWith("/")
      ? normalized.slice(1)
      : normalized;
  });
  if (
    parts.some(
      (part) =>
        !part || part.startsWith("/") || /^[a-zA-Z]:/.test(part) ||
        part.split("/").some((segment) => segment === ".." || segment === "."),
    )
  )
    throw safeError("ZIP entry paths must be relative and cannot traverse directories.");
  const read = (archive, entryName) => {
    if (sensitive.test(entryName)) throw safeError("Sensitive ZIP entry omitted; choose a non-secret file.");
    const { items } = inspectZip(archive);
    const item = items.find(
      (entry) => entry.name === entryName && entry.type === "file",
    );
    if (!item)
      throw safeError(
        `Entry ${entryName} was not found. Use an exact path from the manifest.`,
      );
    try {
      const entries = unzipSync(archive, {
        filter: (entry) => entry.name === item.name,
      });
      const data = entries[item.name];
      if (!data) throw safeError("The ZIP entry could not be opened.");
      if (data.byteLength !== item.size || crc32(data) !== item.crc)
        throw safeError(
          "The ZIP entry is corrupted or has an inconsistent size.",
        );
      return Buffer.from(data);
    } catch (error) {
      if (error.safe) throw error;
      throw safeError(
        "The ZIP entry is corrupted or uses unsupported compression.",
      );
    }
  };
  const outerInfo = inspectZip(buffer);
  const first = read(buffer, parts[0]);
  if (parts.length === 1) return first;
  if (!/\.zip$/i.test(parts[0]))
    throw safeError("The first path component must name a nested .zip entry.");
  if (!hasZipSignature(first))
    throw safeError("The nested entry is not a valid ZIP archive.");
  const nestedInfo = inspectZip(first);
  const totalExpanded = outerInfo.expandedBytes + nestedInfo.expandedBytes;
  if (totalExpanded > MAX_ZIP_EXPANDED_BYTES)
    throw safeError(
      `Outer and nested ZIPs expand to ${totalExpanded} bytes combined; the limit is ${MAX_ZIP_EXPANDED_BYTES} bytes.`,
    );
  return read(first, parts[1]);
}

export function searchZipEntries(buffer, query) {
  const term = String(query || "").trim();
  if (!term || term.length > 200)
    throw safeError("Provide a ZIP search term from 1 to 200 characters.");
  const info = inspectZip(buffer);
  const lower = term.toLocaleLowerCase();
  const pathMatches = info.items.filter((item) => item.name.toLocaleLowerCase().includes(lower));
  const textItems = info.items.filter(
    (item) =>
      item.type === "file" &&
      !sensitive.test(item.name) && TEXT_EXTENSIONS.includes(item.name.toLowerCase().split(".").pop()) &&
      item.size <= 2_000_000,
  );
  const eligible = new Set(textItems.map((item) => item.name));
  let extracted;
  try {
    extracted = unzipSync(buffer, { filter: (entry) => eligible.has(entry.name) });
  } catch {
    throw safeError("ZIP search failed because an entry is corrupted or uses unsupported compression.");
  }
  const contentMatches = [];
  for (const item of textItems) {
    const data = extracted[item.name];
    if (!data || data.byteLength !== item.size || crc32(data) !== item.crc || data.includes(0)) continue;
    const text = Buffer.from(data).toString("utf8");
    const index = text.toLocaleLowerCase().indexOf(lower);
    if (index < 0) continue;
    const line = text.slice(0, index).split(/\r?\n/).length;
    const snippet = text
      .slice(Math.max(0, index - 100), Math.min(text.length, index + term.length + 160))
      .replace(/\s+/g, " ");
    contentMatches.push({ name: item.name, line, snippet });
  }
  return {
    term,
    entryCount: info.count,
    pathMatches,
    contentMatches,
    skippedTextEntries: info.items.filter(
      (item) =>
        item.type === "file" &&
        !sensitive.test(item.name) && TEXT_EXTENSIONS.includes(item.name.toLowerCase().split(".").pop()) &&
        item.size > 2_000_000,
    ).length,
  };
}

export function makeZip(files) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_ZIP_ENTRIES)
    throw safeError(`Provide 1 to ${MAX_ZIP_ENTRIES} files for the ZIP.`);
  const data = Object.create(null);
  let total = 0;
  const seen = new Set();
  for (const file of files) {
    const name = String(file?.name || "").replaceAll("\\", "/");
    if (
      !name ||
      name.startsWith("/") ||
      /^[a-zA-Z]:/.test(name) ||
      name.split("/").some((part) => part === "..")
    )
      throw safeError("A file name contains an unsafe path.");
    if (seen.has(name))
      throw safeError("ZIP files need unique names; rename duplicate entries.");
    seen.add(name);
    const bytes = Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(String(file.content ?? ""), "utf8");
    total += bytes.length;
    if (total > MAX_ARTIFACT_BYTES)
      throw safeError(
        `ZIP input contents total ${total} bytes; tool-output limit is ${MAX_ARTIFACT_BYTES} bytes. Create smaller files or fewer files.`,
      );
    data[name] = new Uint8Array(bytes);
  }
  const zip = Buffer.from(zipSync(data, { level: 6 }));
  if (zip.length > MAX_ARTIFACT_BYTES)
    throw safeError(
      `ZIP output is ${zip.length} bytes; tool-output limit is ${MAX_ARTIFACT_BYTES} bytes.`,
    );
  return zip;
}

export function validatedArchive(buffer) {
  const info = inspectZip(buffer);
  // Large archives remain available for bounded reads, not resident inflated copies.
  if (info.expandedBytes > 32_000_000) return false;
  try {
    const files = unzipSync(buffer);
    for (const item of info.items) {
      const data = files[item.name];
      if (!Object.hasOwn(files, item.name) || data.length !== item.size || crc32(data) !== item.crc) throw Error();
    }
    return true;
  } catch { throw safeError("Corrupt ZIP download: checksum or entry size mismatch. Obtain a complete copy."); }
}
