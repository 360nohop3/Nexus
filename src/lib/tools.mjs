import { pythonMode } from "./packages.mjs";
import { documentTool } from "./create-document.mjs";
import { media } from "./media.mjs";
import { pythonTool, pythonToolWithArchive } from "./python.mjs";
import { fileTool } from "./files.mjs";
import { web } from "./web.mjs";
import { artifactTools } from "./artifacts.mjs";
import {
  connectorTools,
  githubToken,
  vercelToken,
  netlifyToken,
  gitlabToken,
  supabaseUrl,
  supabaseServiceKey,
  neonConnectionString,
  cloudflareToken,
  sentryToken,
  sentryOrg,
  renderToken,
  huggingFaceToken,
} from "./connectors.mjs";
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
    disabled.commit_zip_to_github = "Set GITHUB_TOKEN";
    disabled.create_github_repo = "Set GITHUB_TOKEN";
    disabled.list_github_issues = "Set GITHUB_TOKEN";
    disabled.get_github_repo = "Set GITHUB_TOKEN";
    disabled.list_github_branches = "Set GITHUB_TOKEN";
    disabled.get_github_file = "Set GITHUB_TOKEN";
    disabled.list_github_commits = "Set GITHUB_TOKEN";
    disabled.search_github_repositories = "Set GITHUB_TOKEN";
    disabled.list_github_pull_requests = "Set GITHUB_TOKEN";
    disabled.create_github_issue = "Set GITHUB_TOKEN";
    disabled.fork_github_repo = "Set GITHUB_TOKEN";
    disabled.list_github_releases = "Set GITHUB_TOKEN";
  }
  if (!vercelToken()) {
    disabled.deploy_to_vercel = "Set VERCEL_TOKEN";
    disabled.list_vercel_projects = "Set VERCEL_TOKEN";
    disabled.list_vercel_deployments = "Set VERCEL_TOKEN";
    disabled.get_vercel_deployment = "Set VERCEL_TOKEN";
  }
  if (!netlifyToken()) {
    disabled.deploy_to_netlify = "Set NETLIFY_AUTH_TOKEN";
    disabled.list_netlify_sites = "Set NETLIFY_AUTH_TOKEN";
    disabled.list_netlify_deploys = "Set NETLIFY_AUTH_TOKEN";
  }
  if (!gitlabToken()) {
    disabled.list_gitlab_projects = "Set GITLAB_TOKEN";
    disabled.create_gitlab_project = "Set GITLAB_TOKEN";
    disabled.commit_to_gitlab = "Set GITLAB_TOKEN";
    disabled.get_gitlab_project = "Set GITLAB_TOKEN";
    disabled.list_gitlab_issues = "Set GITLAB_TOKEN";
  }
  if (!supabaseUrl() || !supabaseServiceKey()) {
    disabled.supabase_query = "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY";
    disabled.supabase_insert = "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY";
    disabled.supabase_list_tables = "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY";
    disabled.supabase_list_storage_buckets = "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY";
  }
  if (!neonConnectionString()) {
    disabled.neon_sql = "Set NEON_CONNECTION_STRING";
    disabled.neon_list_tables = "Set NEON_CONNECTION_STRING";
  }
  if (!cloudflareToken()) {
    disabled.cloudflare_list_dns = "Set CLOUDFLARE_API_TOKEN";
    disabled.cloudflare_upsert_dns = "Set CLOUDFLARE_API_TOKEN";
    disabled.cloudflare_list_zones = "Set CLOUDFLARE_API_TOKEN";
  }
  if (!sentryToken() || !sentryOrg()) {
    disabled.sentry_list_issues = "Set SENTRY_AUTH_TOKEN and SENTRY_ORG";
    disabled.sentry_resolve_issue = "Set SENTRY_AUTH_TOKEN and SENTRY_ORG";
    disabled.sentry_get_issue = "Set SENTRY_AUTH_TOKEN and SENTRY_ORG";
  }
  if (!renderToken()) {
    disabled.deploy_to_render = "Set RENDER_API_TOKEN";
    disabled.list_render_services = "Set RENDER_API_TOKEN";
    disabled.list_render_deploys = "Set RENDER_API_TOKEN";
  }
  if (!huggingFaceToken()) {
    disabled.hf_search = "Set HUGGINGFACE_TOKEN";
    disabled.hf_create_repo = "Set HUGGINGFACE_TOKEN";
    disabled.hf_get_repo_info = "Set HUGGINGFACE_TOKEN";
  }
  if (pythonMode === "unavailable") disabled.run_code = "Pyodide runtime missing; install project dependencies";
  if (pythonMode === "stdlib") notes.python_packages = "Optional wheels missing or invalid; run npm run setup:python and restart the app. The run_code standard library remains enabled.";
  return { enabled, disabled, notes };
}
