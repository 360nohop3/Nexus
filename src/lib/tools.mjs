import { pythonMode } from "./packages.mjs";
import { documentTool } from "./create-document.mjs";
import { media } from "./media.mjs";
import { pythonTool, pythonToolWithArchive } from "./python.mjs";
import { fileTool } from "./files.mjs";
import { web } from "./web.mjs";
import { artifactTools } from "./artifacts.mjs";
export function registry(query, { archiveFiles = [] } = {}) {
  return [
    ...media(),
    ...web,
    fileTool(query),
    ...artifactTools,
    ...(process.env.NEXUS_DOCUMENTS === "1" ? [documentTool] : []),
    ...(pythonMode === "unavailable"
      ? []
      : [archiveFiles.length ? pythonToolWithArchive(archiveFiles) : pythonTool]),
  ];
}
