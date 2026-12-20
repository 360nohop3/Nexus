import { Worker } from "node:worker_threads";
import { resolve } from "node:path";
import { reject } from "./http.mjs";
let active = 0;
export async function processDocument(format, data) {
  if (active >= 2) reject(503, "Conversion busy. Try again later.");
  const worker = new Worker(resolve("src/lib/convert-worker.mjs"), {
    workerData: { format, data },
    env: process.env.CLAMSCAN_PATH
      ? { CLAMSCAN_PATH: process.env.CLAMSCAN_PATH }
      : {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 192 },
    stdout: true,
    stderr: true,
  });
  active++;
  let timer;
  try {
    const result = await new Promise((done, fail) => {
      timer = setTimeout(() => fail(Error()), 30000);
      worker.once("message", done);
      worker.once("error", fail);
      worker.once("exit", () => fail(Error()));
    });
    if (result.error) reject(result.status, result.error);
    return [
      result.type,
      typeof result.body === "string" ? result.body : Buffer.from(result.body),
    ];
  } finally {
    clearTimeout(timer);
    await worker.terminate();
    active--;
  }
}
