import { parentPort, workerData } from "node:worker_threads";
import { convert } from "./convert.mjs";
try {
  const [type, body] = await convert(
    workerData.format,
    Buffer.from(workerData.data),
  );
  parentPort.postMessage({ type, body });
} catch (e) {
  parentPort.postMessage({
    status: e.safe ? e.status || 422 : 422,
    error: e.safe ? e.message : "Conversion failed. Check the input file.",
  });
}
