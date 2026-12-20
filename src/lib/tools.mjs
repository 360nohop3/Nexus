import { media } from "./media.mjs";
import { pythonTool } from "./python.mjs";
import { fileTool } from "./files.mjs";
import { web } from "./web.mjs";
import { artifactTools } from "./artifacts.mjs";
export function registry(query) {
  return [
    ...media(),
    ...web,
    fileTool(query),
    ...artifactTools,
    pythonTool,
  ];
}
