import { sensitive } from "../../public/archive-policy.mjs";
import { pythonMode, notice } from "./packages.mjs";
import { existsSync } from "node:fs";
import { fork } from "node:child_process";
import { resolve as pathTo } from "node:path";
import { tool, string } from "./core.mjs";
import { MAX_ARTIFACT_BYTES } from "./sections.mjs";

const MAX_CODE_CHARS = 12_000;
const MAX_RUNTIME_MS = 20_000;
const MAX_OUTPUT_BYTES = MAX_ARTIFACT_BYTES;
const SAFE_FILE =
  /^[a-zA-Z0-9 _.-]{1,100}\.(png|csv|xlsx|pdf|txt|md|json|zip)$/i;

export function runPyodide(
  { code, input = "", archiveFiles = [] },
  { emit = () => {}, stdlib = false, timeoutMs = MAX_RUNTIME_MS } = {},
) {
  if (typeof code !== "string" || !code.trim() || code.length > MAX_CODE_CHARS)
    throw Object.assign(Error("Provide Python code up to 12,000 characters."), {
      safe: true,
    });
  if (typeof input !== "string" || input.length > 12_000)
    throw Object.assign(
      Error("Optional Python input is limited to 12,000 characters."),
      { safe: true },
    );
  if (!Array.isArray(archiveFiles) || archiveFiles.length > 200)
    throw Object.assign(Error("Python archive mount allows up to 200 files."), { safe: true });
  let archiveBytes = 0;
  for (const file of archiveFiles) {
    if (
      !file || typeof file.name !== "string" || typeof file.content !== "string" ||
      sensitive.test(file.name) || file.content.includes("\0") || !file.name || file.name.length > 2000 || file.name.startsWith("/") || /^[a-z]:/i.test(file.name) ||
      file.name.split(/[\\/]/).some((part) => !part || part === "." || part === "..") || /[\x00-\x1f]/.test(file.name)
    )
      throw Object.assign(Error("Python archive mount contains an invalid or unsafe path."), { safe: true });
    archiveBytes += Buffer.byteLength(file.content, "utf8") + Buffer.byteLength(file.name, "utf8");
    if (archiveBytes > 100_000)
      throw Object.assign(Error(`Python archive mount is ${archiveBytes} bytes; limit is 100000 bytes.`), { safe: true });
  }
  const timeout = Math.min(
    MAX_RUNTIME_MS,
    Math.max(1000, Number(timeoutMs) || MAX_RUNTIME_MS),
  );
  return new Promise((resolve, reject) => {
    let finished = false;
    const host = pathTo("src/lib/pyodide-host.mjs");
    const entry = existsSync(host) ? host : pathTo(import.meta.dirname, "pyodide-host.mjs");
    if (!existsSync(entry)) return reject(Object.assign(Error("Python host not installed. Include src/lib/pyodide-*.mjs in the server build and redeploy."), {safe:true}));
    const worker = fork(entry, [], {
      env: {},
      serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      execArgv: ["--wasm-max-mem-pages=4096", "--max-old-space-size=384"],
    });
    worker.send({ code, input, archiveFiles, stdlib });
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      worker.kill("SIGKILL");
      reject(
        Object.assign(
          Error(`Python run exceeded the ${timeout / 1000}-second limit.`),
          { safe: true },
        ),
      );
    }, timeout);
    worker.once("message", (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      worker.kill("SIGKILL");
      if (!result?.ok)
        return reject(
          Object.assign(
            Error(
              `Python execution failed: ${String(result?.error || "Unknown error").slice(0, 900)}`,
            ),
            { safe: true },
          ),
        );
      const files = [];
      let total = 0;
      for (const file of result.files || []) {
        if (!SAFE_FILE.test(file.name) || files.length >= 5) continue;
        const bytes = Buffer.from(file.bytes);
        if (total + bytes.length > MAX_OUTPUT_BYTES) break;
        total += bytes.length;
        emit({ artifact: { name: file.name, data: bytes.toString("base64") } });
        files.push(file.name);
      }
      resolve({
        stdout: String(result.stdout || "").slice(0, 7000),
        downloaded: files.length > 0,
        files,
        memoryLimitMB: 384,
        timeLimitMs: timeout,
      });
    });
    worker.once("error", (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      worker.kill("SIGKILL");
      reject(
        Object.assign(
          Error("Python host could not start. Verify Node child-process support and server runtime files."),
          { safe: true, cause: error },
        ),
      );
    });
    worker.once("exit", (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(
        Object.assign(
          Error(
            `Python host exited before returning a result (${signal || "exit " + code}). Check server process limits, worker packaging and Pyodide installation.`,
          ),
          { safe: true },
        ),
      );
    });
  });
}

function makePythonTool(archiveFiles = []) {
  const mount = archiveFiles.length
    ? ` The user's attached ZIP has a read-only text-file mount at /home/pyodide/archive (${archiveFiles.length} files, up to 100,000 bytes combined). Use pathlib/open/glob to inspect, search, or diff files there; do not write to that mount. A JSON manifest is at /home/pyodide/archive_manifest.json.`
    : "";
  return tool(
    "run_code",
    (pythonMode === "full"
      ? "Run Python with NumPy, Pandas, Matplotlib (Agg), and OpenPyXL"
      : notice + " Run Python") +
      " in an isolated WebAssembly worker for math, data analysis, and tests. No network, no Node APIs or application secrets. Limits: 20 seconds, 384 MB worker memory, 12,000 code/input characters, five output files and 2 MB combined. Save supported outputs under /home/pyodide/out. Only for calculations, data analysis or explicit Python execution. Never for UI design, source generation or local ZIP discovery." + mount,
    {
      language: { type: "string", enum: ["python"] },
      code: string(MAX_CODE_CHARS),
      input: { type: "string", maxLength: 12000 },
      timeout_seconds: { type: "integer", minimum: 1, maximum: 20 },
    },
    ["language", "code"],
    ({ code, input, timeout_seconds }, emit) =>
      runPyodide(
        { code, input, archiveFiles },
        {
          emit,
          timeoutMs: timeout_seconds ? timeout_seconds * 1000 : MAX_RUNTIME_MS,
        },
      ),
  );
}
export const pythonTool = makePythonTool();
export const pythonToolWithArchive = (files) => makePythonTool(files);
