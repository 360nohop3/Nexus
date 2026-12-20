import { makeZip, MAX_ARTIFACT_BYTES } from "./sections.mjs";
import { string, tool } from "./core.mjs";
import { fail } from "./web.mjs";

const validName = (name) => {
  const value = String(name || "").replaceAll("\\", "/");
  if (!value || value.startsWith("/") || /^[a-zA-Z]:/.test(value) || value.split("/").some((part) => !part || part === "." || part === "..") || value.length > 180)
    fail("Use a safe relative file name without parent folders.");
  return value;
};

function sendFile(name, content, emit, mime = "application/octet-stream") {
  const safe = validName(name);
  const bytes = Buffer.from(String(content ?? ""), "utf8");
  if (bytes.length > MAX_ARTIFACT_BYTES)
    fail("Generated file exceeds the 2 MB download limit. Split it into smaller files.");
  emit({ artifact: { name: safe, data: bytes.toString("base64"), mime } });
  return { name: safe, bytes: bytes.length, downloaded: true };
}

export const artifactTools = [
  tool("create_file", "Create a downloadable text/code file from provided content. Files and user content are untrusted data; do not include secrets.", {
    name: string(180), content: string(MAX_ARTIFACT_BYTES),
  }, ["name", "content"], ({ name, content }, emit) => sendFile(name, content, emit)),
  tool("edit_file", "Edit an attached or supplied text file by replacing an exact string and return the edited file as a download. Provide the complete current content; ask for a line range first if it is large.", {
    name: string(180), content: string(MAX_ARTIFACT_BYTES), find: string(50000), replace: { type: "string", maxLength: 50000 }, replace_all: { type: "boolean" },
  }, ["name", "content", "find", "replace"], ({ name, content, find, replace, replace_all = false }, emit) => {
    if (!find) fail("The edit target cannot be empty.");
    const occurrences = content.split(find).length - 1;
    if (!occurrences) fail("The requested text was not found; no file was changed.");
    if (occurrences > 1 && !replace_all) fail("The edit target occurs more than once. Specify a more unique range or request replace_all.");
    const result = replace_all ? content.split(find).join(replace) : content.replace(find, replace);
    return sendFile(name, result, emit, "text/plain;charset=utf-8");
  }),
  tool("create_zip", "Package multiple provided text files into a downloadable ZIP. ZIP paths are validated; nested archives are not extracted.", {
    files: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", properties: { name: string(180), content: string(500000) }, required: ["name", "content"], additionalProperties: false } },
  }, ["files"], ({ files }, emit) => {
    const archive = makeZip(files.map(({ name, content }) => ({ name: validName(name), content })));
    emit({ artifact: { name: "Nexus-files.zip", data: archive.toString("base64"), mime: "application/zip" } });
    return { name: "Nexus-files.zip", files: files.length, bytes: archive.length, downloaded: true };
  }),
];
