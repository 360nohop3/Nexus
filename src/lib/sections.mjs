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
        "ZIP64 archives are not supported; use a standard ZIP under 50 MB.",
      );
    if (offset + size > p || offset + size > buffer.length)
      throw safeError("The ZIP file is corrupted.");
    return { count, offset, size };
  }
  throw safeError("This ZIP is corrupted or has an unsupported format.");
}

export function inspectZip(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  if (!buffer.length || buffer.length > MAX_FILE_BYTES)
    throw safeError("ZIP must be between 1 byte and 50 MB.");
  const dir = findDirectory(buffer);
  if (dir.count > MAX_ZIP_ENTRIES)
    throw safeError(`ZIP contains more than ${MAX_ZIP_ENTRIES} entries.`);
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
    if (flags & 1)
      throw safeError(
        "This ZIP is password-protected. Upload an unprotected copy.",
      );
    const rawName = buffer
      .subarray(cursor + 46, cursor + 46 + nameLength)
      .toString("utf8");
    const name = rawName.replaceAll("\\", "/");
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
    const directory = name.endsWith("/");
    expanded += uncompressedSize;
    if (expanded > MAX_ZIP_EXPANDED_BYTES)
      throw safeError(
        `ZIP expands beyond the ${MAX_ZIP_EXPANDED_BYTES / 1_000_000} MB safety limit.`,
      );
    items.push({
      name,
      type: directory ? "directory" : "file",
      size: uncompressedSize,
    });
    cursor = end;
  }
  if (cursor > dir.offset + dir.size)
    throw safeError("The ZIP central directory is corrupted.");
  return { items, expandedBytes: expanded, count: items.length };
}

export function openZipEntry(buffer, name) {
  const { items } = inspectZip(buffer);
  const item = items.find(
    (entry) => entry.name === name && entry.type === "file",
  );
  if (!item)
    throw safeError(
      "That file is not in the ZIP. Use an exact listed entry name.",
    );
  if (/\.zip$/i.test(item.name))
    throw safeError(
      "Nested ZIP files are listed but are not auto-extracted. Open them separately.",
    );
  try {
    const entries = unzipSync(buffer, {
      filter: (entry) => entry.name === item.name,
    });
    const data = entries[item.name];
    if (!data) throw safeError("The ZIP entry could not be opened.");
    if (data.byteLength !== item.size)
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
        "ZIP output exceeds the 2 MB tool-output limit. Create smaller files or fewer files.",
      );
    data[name] = new Uint8Array(bytes);
  }
  const zip = Buffer.from(zipSync(data, { level: 6 }));
  if (zip.length > MAX_ARTIFACT_BYTES)
    throw safeError("ZIP output exceeds the 2 MB tool-output limit.");
  return zip;
}
