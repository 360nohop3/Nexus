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
  worker.once("message", (result) =>
    process.send(result, () => process.exit()),
  );
  worker.once("error", () => process.exit(1));
});
process.once("disconnect", () => process.exit());
