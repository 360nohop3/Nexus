// Apply the V8 WASM page limit only to this short-lived process.
import { Worker } from "node:worker_threads";
process.once("message", (workerData) => {
  const worker = new Worker(new URL("./pyodide-worker.mjs", import.meta.url), {
    workerData,
    env: {},
    execArgv: [],
    resourceLimits: {
      maxOldGenerationSizeMb: 384,
      maxYoungGenerationSizeMb: 64,
      stackSizeMb: 4,
    },
  });
  let sent = false;
  function finish(result) {
    if (sent) return;
    sent = true;
    process.send(result, () => process.exit());
  }
  worker.once("message", finish);
  worker.once("error", (error) => {
    const code = ["ERR_MODULE_NOT_FOUND", "ERR_WORKER_OUT_OF_MEMORY", "ERR_WORKER_INIT_FAILED"].includes(error.code) ? error.code : "WORKER_ERROR";
    finish({ok:false,error:`Python worker failure (${code}). Check Pyodide installation, worker files and runtime limits.`});
  });
  worker.once("exit", code => finish({ok:false,error:`Python worker exited without a result (exit ${code}). Check worker startup and server runtime support.`}));
});
process.once("disconnect", () => process.exit());
