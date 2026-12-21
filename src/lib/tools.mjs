import { pythonMode } from "./packages.mjs";
import { documentTool } from "./create-document.mjs";
import { media } from "./media.mjs";
import { pythonTool, pythonToolWithArchive } from "./python.mjs";
import { fileTool } from "./files.mjs";
import { web } from "./web.mjs";
import { artifactTools } from "./artifacts.mjs";
import { connectorTools, githubToken, vercelToken } from "./connectors.mjs";
export function registry(query, { archiveFiles = [] } = {}) {
  return [
    ...media(),
    ...web,
    fileTool(query),
    ...artifactTools,
    ...connectorTools(),
    ...(process.env.NEXUS_DOCUMENTS === "1" ? [documentTool] : []),
    ...(pythonMode === "unavailable"
      ? []
      : [archiveFiles.length ? pythonToolWithArchive(archiveFiles) : pythonTool]),
  ];
}
export function toolDiagnostics() {
  const enabled = registry("").map((item) => item.spec.function.name);
  const disabled = {};
  const notes = { python: pythonMode, search: process.env.TAVILY_API_KEY?.trim() ? "Tavily keyed" : "Tavily keyless attempt; provider limits apply", fetching: "Public links only" };
  if (!process.env.ARENA_API_KEY?.trim()) notes.chat = "Set ARENA_API_KEY to use model chat";
  if (!process.env.FAL_KEY?.trim() && !process.env.OPENAI_API_KEY?.trim())
    disabled.generate_image = "Set FAL_KEY or OPENAI_API_KEY";
  if (!process.env.FAL_KEY?.trim()) disabled.generate_video = "Set FAL_KEY";
  if (!process.env.OPENAI_API_KEY?.trim()) disabled.text_to_speech = "Set OPENAI_API_KEY";
  if (process.env.NEXUS_DOCUMENTS !== "1") disabled.create_document = "Set NEXUS_DOCUMENTS=1";
  if (!githubToken()) {
    disabled.commit_to_github = "Set GITHUB_TOKEN";
    disabled.create_github_repo = "Set GITHUB_TOKEN";
  }
  if (!vercelToken()) disabled.deploy_to_vercel = "Set VERCEL_TOKEN";
  if (pythonMode === "unavailable") disabled.run_code = "Pyodide runtime missing; install project dependencies";
  if (pythonMode === "stdlib") notes.python_packages = "Optional wheels missing or invalid; run npm run setup:python and restart the app. The run_code standard library remains enabled.";
  return { enabled, disabled, notes };
}
