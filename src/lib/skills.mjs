// Connector playbooks ("skills"): short, opinionated working guidance
// per connector, appended to the system prompt only when that
// connector's tools are actually enabled for the turn (the tool list
// is already filtered by configured credentials upstream). This is
// the Nexus analogue of Claude's Skills-over-MCP: the playbook ships
// with the connector and loads on demand, instead of bloating every
// prompt with guidance for services that are not connected.

const SKILL_TOOLS = {
  github: [
    "create_github_repo",
    "commit_to_github",
    "commit_zip_to_github",
    "create_github_issue",
    "fork_github_repo",
    "list_github_releases",
    "list_github_branches",
    "list_github_commits",
    "list_github_issues",
    "list_github_pull_requests",
    "get_github_file",
    "get_github_repo",
    "search_github_repositories",
  ],
  vercel: [
    "deploy_to_vercel",
    "list_vercel_projects",
    "list_vercel_deployments",
    "get_vercel_deployment",
  ],
  netlify: ["deploy_to_netlify", "list_netlify_sites", "list_netlify_deploys"],
  gitlab: [
    "commit_to_gitlab",
    "create_gitlab_project",
    "get_gitlab_project",
    "list_gitlab_issues",
    "list_gitlab_projects",
  ],
  supabase: [
    "supabase_query",
    "supabase_insert",
    "supabase_list_tables",
    "supabase_list_storage_buckets",
  ],
  neon: ["neon_sql", "neon_list_tables"],
  cloudflare: [
    "cloudflare_list_dns",
    "cloudflare_list_zones",
    "cloudflare_upsert_dns",
  ],
  sentry: ["sentry_list_issues", "sentry_get_issue", "sentry_resolve_issue"],
  render: ["deploy_to_render", "list_render_services", "list_render_deploys"],
  huggingface: ["hf_search", "hf_create_repo", "hf_get_repo_info"],
};

const SKILLS = {
  github:
    "Verify the repo exists (get_github_repo) before committing; never invent URLs. Create any missing files first with create_file, then commit_to_github naming conversation files exactly. For archives use commit_zip_to_github (unpacked, sensitive files skipped and reported). Omit repo only when a server default is configured, otherwise ask for owner/repo. Report branch/commit/file URLs only when the tool returns them.",
  vercel:
    "Deploy only complete projects (entry file plus build config for frameworks). Use list_vercel_projects first when the target project is unclear, and get_vercel_deployment to check build state. Report the deployment URL only from tool results. If a deploy fails on missing env vars, say which variable is needed instead of claiming success.",
  netlify:
    "Deploy complete site output; list_netlify_sites first when the target site is unclear. A ZIP deploy is supported. Report the site/deploy URL only from tool results, and check list_netlify_deploys when asked whether a deploy finished.",
  gitlab:
    "Mirror the GitHub flow: verify the project first, create missing files before committing, never invent URLs. If calls fail with 403, the token likely lacks api/write_repository scope — say so plainly.",
  supabase:
    "Always list_tables before querying or inserting so column names are exact. The service-role key bypasses row-level security, so inserts are real writes. Check storage buckets with supabase_list_storage_buckets before referencing files. Report row counts from tool results only.",
  neon:
    "Run neon_list_tables before writing SQL so schema assumptions are exact. neon_sql can mutate data: keep statements narrow (targeted WHERE clauses, no blanket deletes), and let the approval card confirm writes. Never echo the connection string.",
  cloudflare:
    "List zones first, then list_dns to see existing records before upserting. An upsert creates or replaces the exact name/type pair; watch for A/AAAA/CNAME conflicts on the same name. Report the record id from the tool result.",
  sentry:
    "List issues first and get the issue details before resolving anything. Resolving is a write and waits for approval. Quote issue titles/ids only from tool results, and note the org slug comes from connector configuration.",
  render:
    "List services first when the target is unclear. deploy_to_render triggers a build of an already-configured service — it cannot fix build settings. Check list_render_deploys for build state and report service/deploy ids only from results.",
  huggingface:
    "Search (hf_search) before creating to avoid duplicates. hf_create_repo needs a write-scoped token; on 403, say the token scope is the likely cause. Report repo ids only from tool results.",
};

const LABELS = {
  github: "GitHub",
  vercel: "Vercel",
  netlify: "Netlify",
  gitlab: "GitLab",
  supabase: "Supabase",
  neon: "Neon",
  cloudflare: "Cloudflare",
  sentry: "Sentry",
  render: "Render",
  huggingface: "Hugging Face",
};

const ORDER = [
  "github",
  "vercel",
  "netlify",
  "gitlab",
  "supabase",
  "neon",
  "cloudflare",
  "sentry",
  "render",
  "huggingface",
];

export function connectorSkillsText(toolNames) {
  const enabled = new Set(toolNames || []);
  const sections = ORDER.filter((id) =>
    SKILL_TOOLS[id].some((name) => enabled.has(name)),
  ).map((id) => {
    return `${LABELS[id]} playbook: ${SKILLS[id]}`;
  });
  if (!sections.length) return "";
  return `\nConnector playbooks (apply when using these tools):\n${sections.join("\n")}`;
}

export { SKILLS, SKILL_TOOLS };
