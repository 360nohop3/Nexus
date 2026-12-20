import { media } from "./media.mjs";
import { pythonTool } from "./python.mjs";
import { fileTool } from "./files.mjs";
import { web } from "./web.mjs";
export function registry(query) {
  return [
    ...media(),
    ...web,
    fileTool(query),
    ...(process.env.E2B_API_KEY ? [pythonTool] : []),
  ];
}
