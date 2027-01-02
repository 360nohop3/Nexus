import { tool, string } from "./core.mjs";
import { fail, resolveSharedFile } from "./web.mjs";
import Zip from "adm-zip";
import { inspectZip, openZipEntry } from "./sections.mjs";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { requestGithubToken, requestConnectorToken } from "./request-context.mjs";
import { githubOAuthConfigured } from "./github-oauth.mjs";

// Top 10 coding connectors: GitHub, Vercel, Netlify, GitLab, Supabase,
// Neon, Cloudflare DNS, Sentry, Render and Hugging Face. Tokens are
// server-only env configuration, following the same pattern as FAL_KEY:
// a connector's tools simply do not exist for the model until the owner
// configures it, and no credential ever reaches the browser. With them
// set, Nexus can commit code, deploy sites and backends, query databases,
// manage DNS, triage errors and search ML models from chat — no
// ZIP download/upload round-trip.

export const envGithubToken = () =>
  (process.env.GITHUB_TOKEN || process.env.NEXUS_GITHUB_TOKEN || "").trim();

// The visitor's own connected GitHub token (request context, from
// their encrypted cookie) wins over the shared deployer env fallback.
export const githubToken = () => requestGithubToken() || envGithubToken();
export const vercelToken = () =>
  requestConnectorToken("vercel") || (process.env.VERCEL_TOKEN || "").trim();
export const vercelTeamId = () =>
  requestConnectorToken("vercelTeam") ||
  (process.env.VERCEL_TEAM_ID || "").trim() ||
  null;
export const netlifyToken = () =>
  requestConnectorToken("netlify") ||
  (process.env.NETLIFY_AUTH_TOKEN || "").trim();
export const netlifySiteId = () =>
  requestConnectorToken("netlifySite") ||
  (process.env.NETLIFY_SITE_ID || "").trim();
export const gitlabToken = () =>
  requestConnectorToken("gitlab") || (process.env.GITLAB_TOKEN || "").trim();
export const gitlabBaseUrl = () =>
  (process.env.GITLAB_URL || "https://gitlab.com").trim().replace(/\/+$/, "");
export const supabaseUrl = () =>
  (
    requestConnectorToken("supabaseUrl") ||
    (process.env.SUPABASE_URL || "").trim()
  ).replace(/\/+$/, "");
export const supabaseServiceKey = () =>
  (
    requestConnectorToken("supabaseKey") ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    ""
  ).trim();
export const neonConnectionString = () =>
  requestConnectorToken("neon") ||
  (process.env.NEON_CONNECTION_STRING || "").trim();
export const cloudflareToken = () =>
  requestConnectorToken("cloudflare") ||
  (process.env.CLOUDFLARE_API_TOKEN || "").trim();
export const cloudflareZoneId = () =>
  requestConnectorToken("cloudflareZone") ||
  (process.env.CLOUDFLARE_ZONE_ID || "").trim();
export const sentryToken = () =>
  requestConnectorToken("sentry") ||
  (process.env.SENTRY_AUTH_TOKEN || "").trim();
export const sentryOrg = () =>
  requestConnectorToken("sentryOrg") || (process.env.SENTRY_ORG || "").trim();
export const renderToken = () =>
  requestConnectorToken("render") ||
  (process.env.RENDER_API_TOKEN || "").trim();
export const renderServiceId = () =>
  requestConnectorToken("renderService") ||
  (process.env.RENDER_SERVICE_ID || "").trim();
export const huggingFaceToken = () =>
  requestConnectorToken("huggingface") ||
  (process.env.HUGGINGFACE_TOKEN || process.env.HF_TOKEN || "").trim();

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[\w.-]{1,100}$/;

export function parseRepo(value) {
  if (typeof value !== "string") return null;
  const m = value
    .trim()
    .replace(/^https?:\/\/github\.com\//, "")
    .replace(/\.git$/, "")
    .match(/^([^/\s]+)\/([^/\s]+)$/);
  if (!m || !OWNER_RE.test(m[1]) || !REPO_RE.test(m[2]) || m[2] === "." || m[2] === "..")
    return null;
  return { owner: m[1], repo: m[2] };
}

export function defaultGithubRepo() {
  return parseRepo(process.env.NEXUS_GITHUB_REPO || "");
}

async function apiJson(url, options = {}) {
  let res;
  try {
    res = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    fail("Could not reach the service. Check the connection and retry.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    // Providers like GitHub put the actionable reason in errors[0]
    // behind a generic headline ("Repository creation failed." /
    // "name already exists on this account") — surface both.
    const detail = Array.isArray(body?.errors) ? body.errors[0]?.message : null;
    const base =
      body?.message || body?.error?.message || detail || "unknown error";
    fail(
      `${options.label || "Service"} request failed (HTTP ${res.status}): ${
        detail && detail !== base ? `${base} ${detail}` : base
      }`,
    );
  }
  return body;
}

const ghHeaders = (token) => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "Content-Type": "application/json",
});
const gh = (token, path, options = {}) =>
  apiJson(`https://api.github.com${path}`, {
    ...options,
    label: "GitHub",
    headers: { ...ghHeaders(token), ...(options.headers || {}) },
  });

export function validRepoPath(path) {
  const value = String(path || "").replaceAll("\\", "/");
  if (
    !value ||
    value.startsWith("/") ||
    value.length > 300 ||
    value.split("/").some((p) => !p || p === "." || p === "..")
  )
    fail(`Unsafe file path: ${path}. Use a plain relative path inside the repo.`);
  return value;
}

const ghPath = (path) =>
  path.split("/").map(encodeURIComponent).join("/");

// Commit files to a branch via the Contents API (one commit per file).
// Creates the branch from the default branch when it does not exist yet.
export async function commitFiles({ token, owner, repo, branch, message, files }) {
  if (!OWNER_RE.test(owner || "") || !REPO_RE.test(repo || ""))
    fail("Invalid GitHub owner/repo. Use the form owner/name.");
  if (!Array.isArray(files) || !files.length || files.length > 100)
    fail("Commit between 1 and 100 files.");
  for (const f of files) {
    validRepoPath(f.path);
    if (!Buffer.isBuffer(f.content) || f.content.length > 900000)
      fail(
        `File ${f.path} is too large for a direct commit (900 KB limit). Split it or commit a smaller entry point.`,
      );
  }
  const base = `/repos/${owner}/${repo}`;
  const repoInfo = await gh(token, base);
  const requestedBranch = branch?.trim() || repoInfo.default_branch;
  if (!requestedBranch) fail("Could not determine the repository default branch.");
  const refOf = async (name) => {
    try {
      const ref = await gh(token, `${base}/git/ref/heads/${name}`);
      return ref.object.sha;
    } catch {
      return null;
    }
  };
  let targetBranch = requestedBranch;
  let emptyRepo = false;
  if (!(await refOf(targetBranch))) {
    const fromSha = await refOf(repoInfo.default_branch);
    if (fromSha) {
      await gh(token, `${base}/git/refs`, {
        method: "POST",
        body: JSON.stringify({ ref: `refs/heads/${targetBranch}`, sha: fromSha }),
      });
    } else {
      // Neither branch has a ref: an empty repository with no commits
      // yet (for example one Nexus just created). The Contents API
      // creates the root commit on the default branch, so seed it there
      // instead of failing before the first write.
      emptyRepo = true;
      targetBranch = repoInfo.default_branch || requestedBranch;
    }
  }
  const urls = [];
  for (const f of files) {
    let sha;
    try {
      const existing = await gh(
        token,
        `${base}/contents/${ghPath(f.path)}?ref=${encodeURIComponent(targetBranch)}`,
      );
      sha = existing.sha;
    } catch {
      sha = undefined;
    }
    const putFile = (withBranch) =>
      gh(token, `${base}/contents/${ghPath(f.path)}`, {
        method: "PUT",
        body: JSON.stringify({
          message,
          content: f.content.toString("base64"),
          ...(withBranch ? { branch: targetBranch } : {}),
          ...(sha ? { sha } : {}),
        }),
      });
    let saved;
    try {
      saved = await putFile(true);
    } catch (firstError) {
      // Seeding an empty repository: GitHub creates the default branch
      // when the branch parameter is omitted, but can reject a write
      // that names a branch which does not exist yet. Retry once
      // without it; genuine failures (e.g. token permissions) still
      // surface from the retry.
      if (!emptyRepo) throw firstError;
      saved = await putFile(false);
    }
    if (saved.content?.html_url) urls.push(saved.content.html_url);
  }
  if (emptyRepo && requestedBranch !== targetBranch) {
    // The requested branch could not exist in the empty repo; now that
    // the default branch has its root commit, point the requested
    // branch at the same tip so the files land on the branch asked for.
    const tip = await refOf(targetBranch);
    if (tip) {
      try {
        await gh(token, `${base}/git/refs`, {
          method: "POST",
          body: JSON.stringify({ ref: `refs/heads/${requestedBranch}`, sha: tip }),
        });
        targetBranch = requestedBranch;
      } catch {
        // Files are safely committed on the default branch either way.
      }
    }
  }
  return {
    committed: `Committed ${files.length} file(s) to ${owner}/${repo}@${targetBranch}`,
    repo: `${owner}/${repo}`,
    branch: targetBranch,
    files: files.map((f) => f.path),
    urls,
  };
}

export async function createGitHubRepo({ token, name, isPrivate = false }) {
  if (!REPO_RE.test(name || "") || name === "." || name === "..")
    fail("Invalid repo name. Use letters, digits, dots, hyphens or underscores.");
  const created = await gh(token, "/user/repos", {
    method: "POST",
    body: JSON.stringify({ name, private: !!isPrivate }),
  });
  return {
    committed: `Created GitHub repo ${created.full_name}`,
    repo: created.full_name,
    branch: created.default_branch || "main",
    files: [],
    urls: created.html_url ? [created.html_url] : [],
  };
}

export const sanitizeVercelName = (value) => {
  const name = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  return name || "nexus-site";
};

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Deploy prebuilt files straight to Vercel (files-API deployments), then
// poll until the deployment is promoted to production (current Vercel
// API: POST /v13/deployments, files inline with encoding "base64", and a
// production deployment only serves traffic once readySubstate is
// PROMOTED — READY alone is not live).
export async function deployFiles({
  token,
  teamId,
  name,
  files,
  pollIntervalMs = 3000,
  timeoutMs = 100000,
  sleep = defaultSleep,
}) {
  if (!Array.isArray(files) || !files.length || files.length > 50)
    fail("Deploy between 1 and 50 files.");
  let total = 0;
  for (const f of files) {
    validRepoPath(f.path);
    if (!Buffer.isBuffer(f.content)) fail(`File ${f.path} has no content to deploy.`);
    total += f.content.length;
  }
  if (total > 20_000_000) fail("Deployment is over the 20 MB upload limit. Deploy fewer files.");
  const team = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const projectName = sanitizeVercelName(name);
  // Never overwrite an unintended project — above all not the Vercel
  // project serving Nexus itself (VERCEL_PROJECT_ID is set by Vercel on
  // its own deployments). NEXUS_VERCEL_PROTECTED_PROJECTS overrides the
  // default protected-name list.
  const protectedNames = (
    process.env.NEXUS_VERCEL_PROTECTED_PROJECTS ?? "nexus"
  )
    .split(",")
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  if (protectedNames.includes(projectName))
    fail(
      `Refusing to deploy to the protected Vercel project "${projectName}". Choose a different project name (the owner can adjust NEXUS_VERCEL_PROTECTED_PROJECTS on the server).`,
    );
  let existingProject = null;
  try {
    existingProject = await apiJson(
      `https://api.vercel.com/v9/projects/${encodeURIComponent(projectName)}${team}`,
      { label: "Vercel", headers },
    );
  } catch {
    existingProject = null; // not found (or lookup failed): treat as new
  }
  const selfProjectId = (process.env.VERCEL_PROJECT_ID || "").trim();
  if (existingProject?.id && selfProjectId && existingProject.id === selfProjectId)
    fail(
      `Refusing to deploy to Vercel project "${projectName}" — it is the project serving this Nexus deployment. Pick a different project name.`,
    );
  const created = await apiJson(`https://api.vercel.com/v13/deployments${team}`, {
    label: "Vercel",
    method: "POST",
    headers,
    body: JSON.stringify({
      name: projectName,
      target: "production",
      // projectSettings is required on a project's first deployment and
      // saved afterwards; only send it for a new project so an existing
      // project's settings are never overwritten.
      ...(existingProject ? {} : { projectSettings: { framework: null } }),
      files: files.map((f) => ({
        file: f.path,
        data: f.content.toString("base64"),
        encoding: "base64",
      })),
    }),
  });
  const url = created.url ? `https://${created.url}` : null;
  let state = created.readyState;
  let substate = created.readySubstate;
  const deadline = Date.now() + timeoutMs;
  while (!(state === "READY" && substate === "PROMOTED")) {
    if (["ERROR", "CANCELED"].includes(state))
      fail(
        `Vercel deployment failed${created.errorMessage ? `: ${created.errorMessage}` : ""}. Check the Vercel dashboard for build logs.`,
      );
    if (Date.now() > deadline)
      fail(
        `Vercel deployment is still building after ${Math.round(timeoutMs / 1000)}s${url ? ` — check ${url} in a moment` : ""}.`,
      );
    await sleep(pollIntervalMs);
    const current = await apiJson(
      `https://api.vercel.com/v13/deployments/${created.id}${team}`,
      { label: "Vercel", headers },
    );
    state = current.readyState;
    substate = current.readySubstate;
    if (current.errorMessage) created.errorMessage = current.errorMessage;
    if (current.url) created.url = `https://${current.url}`;
  }
  const finalUrl = created.url?.startsWith("http") ? created.url : url;
  return {
    deployed: `Deployed to Vercel: ${finalUrl || "deployment ready"}`,
    url: finalUrl,
    name: projectName,
    files: files.map((f) => f.path),
  };
}

// --- GitHub issues (read) -------------------------------------------------

function ghRepoOrFail(owner, repo) {
  if (!OWNER_RE.test(owner || "") || !REPO_RE.test(repo || ""))
    fail("Invalid GitHub owner/repo. Use the form owner/name.");
}

/* Model-supplied list limits are clamped, never fatal: asking for 100
   (or a fractional/blank value) used to fail the whole tool call and
   force a retry round-trip (seen live with list_vercel_projects).
   Missing/invalid/<1 falls back to 20; anything above 50 becomes 50. */
function ghLimitOrFail(limit) {
  const n = Number(limit);
  if (!Number.isFinite(n) || n < 1) return 20;
  return Math.min(50, Math.floor(n));
}

export async function getGitHubRepo({ token, owner, repo }) {
  ghRepoOrFail(owner, repo);
  const r = await gh(token, `/repos/${owner}/${repo}`);
  return {
    summary: `${r.full_name}: ${r.private ? "private" : "public"} repo, default branch ${r.default_branch || "main"}, ${r.stargazers_count ?? 0} stars, ${r.forks_count ?? 0} forks, ${r.open_issues_count ?? 0} open issues`,
    repo: r.full_name,
    description: String(r.description || "").slice(0, 500) || null,
    language: r.language || null,
    defaultBranch: r.default_branch || null,
    stars: r.stargazers_count ?? null,
    forks: r.forks_count ?? null,
    openIssues: r.open_issues_count ?? null,
    private: !!r.private,
    url: r.html_url || null,
  };
}

export async function listGitHubBranches({ token, owner, repo }) {
  ghRepoOrFail(owner, repo);
  const branches = await gh(token, `/repos/${owner}/${repo}/branches?per_page=100`);
  const list = (Array.isArray(branches) ? branches : []).map((b) => ({
    name: String(b.name || ""),
    protected: !!b.protected,
  }));
  return {
    summary: `${list.length} branch(es) in ${owner}/${repo}`,
    repo: `${owner}/${repo}`,
    branches: list,
  };
}

export async function getGitHubFile({ token, owner, repo, path, ref }) {
  ghRepoOrFail(owner, repo);
  const cleanPath = String(path || "")
    .replaceAll("\\", "/")
    .replace(/^\/+/, "");
  if (
    !cleanPath ||
    cleanPath.split("/").some((seg) => seg === "" || seg === "." || seg === "..")
  )
    fail("Invalid file path. Use a path inside the repo, for example src/index.js.");
  const encoded = cleanPath.split("/").map(encodeURIComponent).join("/");
  const query = ref ? `?ref=${encodeURIComponent(String(ref))}` : "";
  const r = await gh(token, `/repos/${owner}/${repo}/contents/${encoded}${query}`);
  if (Array.isArray(r))
    return {
      summary: `${cleanPath} is a directory in ${owner}/${repo} with ${r.length} entr${r.length === 1 ? "y" : "ies"}`,
      repo: `${owner}/${repo}`,
      path: cleanPath,
      entries: r.map((e) => ({
        name: String(e.name || ""),
        type: e.type || null,
      })),
    };
  if (r?.type !== "file" || r.encoding !== "base64" || typeof r.content !== "string")
    return {
      summary: `${cleanPath} in ${owner}/${repo} is not readable as a text file (${r?.size ?? "?"} bytes)`,
      repo: `${owner}/${repo}`,
      path: cleanPath,
      size: r?.size ?? null,
      content: null,
    };
  const text = Buffer.from(r.content.replace(/\n/g, ""), "base64").toString("utf8");
  const truncated = text.length > 20000;
  return {
    summary: `${cleanPath} in ${owner}/${repo}: ${text.length} chars${truncated ? ", truncated to 20000" : ""}`,
    repo: `${owner}/${repo}`,
    path: cleanPath,
    branch: ref ? String(ref) : null,
    content: truncated ? text.slice(0, 20000) : text,
    truncated,
  };
}

export async function listGitHubCommits({ token, owner, repo, branch, limit = 20 }) {
  ghRepoOrFail(owner, repo);
  const perPage = ghLimitOrFail(limit);
  const params = new URLSearchParams({ per_page: String(perPage) });
  if (branch) params.set("sha", String(branch));
  const commits = await gh(token, `/repos/${owner}/${repo}/commits?${params}`);
  const mapped = (Array.isArray(commits) ? commits : []).map((c) => ({
    sha: String(c.sha || "").slice(0, 12),
    message: String(c.commit?.message || "").split("\n")[0].slice(0, 200),
    author: c.commit?.author?.name || c.author?.login || "unknown",
    date: c.commit?.author?.date || null,
  }));
  return {
    summary: `${mapped.length} commit(s) in ${owner}/${repo}${branch ? `@${branch}` : ""}`,
    repo: `${owner}/${repo}`,
    commits: mapped,
  };
}

export async function searchGitHubRepositories({ token, query, limit = 20 }) {
  const q = String(query || "").trim();
  if (!q) fail("Search query is required.");
  const perPage = ghLimitOrFail(limit);
  const params = new URLSearchParams({ q, per_page: String(perPage) });
  const r = await gh(token, `/search/repositories?${params}`);
  const items = (Array.isArray(r?.items) ? r.items : []).map((i) => ({
    repo: i.full_name,
    description: String(i.description || "").slice(0, 300) || null,
    stars: i.stargazers_count ?? null,
    forks: i.forks_count ?? null,
    language: i.language || null,
    url: i.html_url || null,
  }));
  return {
    summary: `${items.length} repositories matching "${q.slice(0, 80)}"`,
    total: r?.total_count ?? items.length,
    repositories: items,
  };
}

export async function listGitHubPullRequests({ token, owner, repo, state = "open", limit = 20 }) {
  ghRepoOrFail(owner, repo);
  if (!["open", "closed", "all"].includes(state))
    fail("Pull request state must be open, closed or all.");
  const perPage = ghLimitOrFail(limit);
  const pulls = await gh(
    token,
    `/repos/${owner}/${repo}/pulls?state=${state}&per_page=${perPage}`,
  );
  const mapped = (Array.isArray(pulls) ? pulls : []).map((p) => ({
    number: p.number,
    title: String(p.title || "").slice(0, 300),
    author: p.user?.login || null,
    head: p.head?.ref || null,
    base: p.base?.ref || null,
    url: p.html_url || null,
  }));
  return {
    summary: `${mapped.length} ${state} pull request(s) in ${owner}/${repo}`,
    repo: `${owner}/${repo}`,
    pullRequests: mapped,
  };
}

export async function createGitHubIssue({ token, owner, repo, title, body, labels }) {
  ghRepoOrFail(owner, repo);
  const cleanTitle = String(title || "").trim().slice(0, 500);
  if (!cleanTitle) fail("Issue title is required.");
  const payload = { title: cleanTitle };
  if (typeof body === "string" && body) payload.body = body.slice(0, 65536);
  if (Array.isArray(labels) && labels.length)
    payload.labels = labels.map((l) => String(l).slice(0, 50)).slice(0, 20);
  const r = await gh(token, `/repos/${owner}/${repo}/issues`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return {
    summary: `Created issue #${r.number} on ${owner}/${repo}: ${r.title}`,
    issue: r.number,
    url: r.html_url || null,
  };
}

export async function forkGitHubRepo({ token, owner, repo, organization }) {
  ghRepoOrFail(owner, repo);
  const r = await gh(token, `/repos/${owner}/${repo}/forks`, {
    method: "POST",
    body: JSON.stringify(
      organization ? { organization: String(organization).slice(0, 100) } : {},
    ),
  });
  return {
    summary: r?.full_name
      ? `Forked ${owner}/${repo} to ${r.full_name}`
      : `Fork of ${owner}/${repo} requested — it is being created under your account`,
    fork: r?.full_name || null,
    url: r?.html_url || null,
  };
}

// --- Read helpers for tools 34-50 (deploy platforms, hosts, data) ----------

const bearerJson = (token) => ({
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
});

export async function listGitHubReleases({ token, owner, repo, limit = 20 }) {
  ghRepoOrFail(owner, repo);
  const perPage = ghLimitOrFail(limit);
  const releases = await gh(
    token,
    `/repos/${owner}/${repo}/releases?per_page=${perPage}`,
  );
  const mapped = (Array.isArray(releases) ? releases : []).map((r) => ({
    tag: r.tag_name || null,
    name: r.name || null,
    draft: !!r.draft,
    prerelease: !!r.prerelease,
    publishedAt: r.published_at || null,
    url: r.html_url || null,
  }));
  return {
    summary: `${mapped.length} release(s) in ${owner}/${repo}`,
    repo: `${owner}/${repo}`,
    releases: mapped,
  };
}

export async function listVercelProjects({ token, teamId, limit = 20 }) {
  const lim = ghLimitOrFail(limit);
  const team = teamId ? `&teamId=${encodeURIComponent(teamId)}` : "";
  const data = await apiJson(
    `https://api.vercel.com/v9/projects?limit=${lim}${team}`,
    { label: "Vercel", headers: bearerJson(token) },
  );
  const projects = (Array.isArray(data?.projects) ? data.projects : []).map(
    (p) => ({
      id: p.id,
      name: p.name,
      framework: p.framework || null,
      url: p.targets?.production?.url
        ? `https://${p.targets.production.url}`
        : null,
      updatedAt: p.updatedAt || null,
    }),
  );
  return { summary: `${projects.length} Vercel project(s)`, projects };
}

export async function listVercelDeployments({ token, teamId, projectId, limit = 20 }) {
  const lim = ghLimitOrFail(limit);
  const params = new URLSearchParams({ limit: String(lim) });
  if (teamId) params.set("teamId", teamId);
  if (String(projectId || "").trim())
    params.set("projectId", String(projectId).trim().slice(0, 100));
  const data = await apiJson(
    `https://api.vercel.com/v6/deployments?${params}`,
    { label: "Vercel", headers: bearerJson(token) },
  );
  const deployments = (
    Array.isArray(data?.deployments) ? data.deployments : []
  ).map((d) => ({
    id: d.uid || d.id,
    name: d.name || null,
    url: d.url ? `https://${d.url}` : null,
    state: d.readyState || null,
    target: d.target || null,
    createdAt: d.createdAt || null,
  }));
  return {
    summary: `${deployments.length} Vercel deployment(s)${projectId ? ` for project ${projectId}` : ""}`,
    deployments,
  };
}

export async function getVercelDeployment({ token, teamId, id }) {
  const key = String(id || "").trim().slice(0, 300);
  if (!key) fail("Provide a Vercel deployment id or URL.");
  const team = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
  const d = await apiJson(
    `https://api.vercel.com/v13/deployments/${encodeURIComponent(key)}${team}`,
    { label: "Vercel", headers: bearerJson(token) },
  );
  return {
    summary: `Vercel deployment ${d.id} (${d.name || "unnamed"}) is ${d.readyState || "unknown"}${d.target ? ` (${d.target})` : ""}`,
    deployment: {
      id: d.id,
      name: d.name || null,
      url: d.url ? `https://${d.url}` : null,
      state: d.readyState || null,
      substate: d.readySubstate || null,
      target: d.target || null,
      createdAt: d.createdAt || null,
    },
  };
}

export async function listNetlifySites({ token, limit = 20 }) {
  const lim = ghLimitOrFail(limit);
  const data = await apiJson(
    `https://api.netlify.com/api/v1/sites?per_page=${lim}`,
    { label: "Netlify", headers: { Authorization: `Bearer ${token}` } },
  );
  const sites = (Array.isArray(data) ? data : []).map((s) => ({
    id: s.id,
    name: s.name || null,
    url: s.ssl_url || s.url || null,
    updatedAt: s.updated_at || null,
  }));
  return { summary: `${sites.length} Netlify site(s)`, sites };
}

export async function listNetlifyDeploys({ token, siteId, limit = 20 }) {
  const site = String(siteId || "").trim();
  if (!site)
    fail("No Netlify site id. Pass siteId or set NETLIFY_SITE_ID on the server.");
  const lim = ghLimitOrFail(limit);
  const data = await apiJson(
    `https://api.netlify.com/api/v1/sites/${encodeURIComponent(site)}/deploys?per_page=${lim}`,
    { label: "Netlify", headers: { Authorization: `Bearer ${token}` } },
  );
  const deploys = (Array.isArray(data) ? data : []).map((d) => ({
    id: d.id,
    state: d.state || d.status || null,
    url: d.ssl_url || d.url || null,
    createdAt: d.created_at || null,
  }));
  return {
    summary: `${deploys.length} Netlify deploy(s) for site ${site}`,
    siteId: site,
    deploys,
  };
}

export async function listRenderServices({ token, limit = 20 }) {
  const lim = ghLimitOrFail(limit);
  const data = await apiJson(
    `https://api.render.com/v1/services?limit=${lim}`,
    { label: "Render", headers: bearerJson(token) },
  );
  const services = (Array.isArray(data) ? data : []).map((e) => {
    const s = e?.service || e || {};
    return {
      id: s.id || null,
      name: s.name || null,
      type: s.type || null,
      suspended: !!s.suspended,
      url: s.serviceDetails?.url || null,
    };
  });
  return { summary: `${services.length} Render service(s)`, services };
}

export async function listRenderDeploys({ token, serviceId, limit = 20 }) {
  const svc = String(serviceId || "").trim();
  if (!svc)
    fail("No Render service id. Pass serviceId or set RENDER_SERVICE_ID on the server.");
  const lim = ghLimitOrFail(limit);
  const data = await apiJson(
    `https://api.render.com/v1/services/${encodeURIComponent(svc)}/deploys?limit=${lim}`,
    { label: "Render", headers: bearerJson(token) },
  );
  const deploys = (Array.isArray(data) ? data : []).map((e) => {
    const d = e?.deploy || e || {};
    return {
      id: d.id || null,
      status: d.status || null,
      createdAt: d.createdAt || null,
      finishedAt: d.finishedAt || null,
      trigger: d.trigger || null,
    };
  });
  return {
    summary: `${deploys.length} Render deploy(s) for service ${svc}`,
    serviceId: svc,
    deploys,
  };
}

function glProjectOrFail(project) {
  const target = String(project || "").trim();
  if (!(/^\d+$/.test(target) || /^[\w.-]+(?:\/[\w.-]+)+$/.test(target)))
    fail("Invalid GitLab project. Use a path like group/subgroup/repo or its numeric id.");
  return target;
}

export async function getGitLabProject({ token, base, project }) {
  const target = glProjectOrFail(project);
  const p = await gl(token, base, `/api/v4/projects/${encodeURIComponent(target)}`);
  return {
    summary: `${p.path_with_namespace}: ${p.visibility || "?"} project, default branch ${p.default_branch || "main"}`,
    project: {
      path: p.path_with_namespace || target,
      name: p.name || null,
      visibility: p.visibility || null,
      defaultBranch: p.default_branch || null,
      description: String(p.description || "").slice(0, 500) || null,
      stars: p.star_count ?? null,
      forks: p.forks_count ?? null,
      url: p.web_url || null,
    },
  };
}

export async function listGitLabIssues({ token, base, project, state = "opened", limit = 20 }) {
  const target = glProjectOrFail(project);
  if (!["opened", "closed", "all"].includes(state))
    fail("Issue state must be opened, closed or all.");
  const perPage = ghLimitOrFail(limit);
  const data = await gl(
    token,
    base,
    `/api/v4/projects/${encodeURIComponent(target)}/issues?state=${state}&per_page=${perPage}`,
  );
  const issues = (Array.isArray(data) ? data : []).map((i) => ({
    iid: i.iid,
    title: String(i.title || "").slice(0, 300),
    state: i.state || null,
    labels: (i.labels || []).map((l) => String(l).slice(0, 60)),
    url: i.web_url || null,
  }));
  return {
    summary: `${issues.length} ${state} issue(s) in GitLab project ${target}`,
    project: target,
    issues,
  };
}

export async function hfGetRepoInfo({ token, id, kind = "model" }) {
  const endpoint = HF_KINDS[kind];
  if (!endpoint) fail("Kind must be model, dataset or space.");
  const repoId = String(id || "").trim();
  if (
    !/^[\w.-]+(\/[\w.-]+)?$/.test(repoId) ||
    /(^|\/)\.\.?($|\/)/.test(repoId)
  )
    fail("Invalid Hugging Face repo id. Use name or owner/name with letters, digits, dots, hyphens or underscores.");
  const data = await apiJson(
    `https://huggingface.co/api/${endpoint}/${repoId.split("/").map(encodeURIComponent).join("/")}`,
    { label: "Hugging Face", headers: { Authorization: `Bearer ${token}` } },
  );
  return {
    summary: `${kind} ${data?.id || repoId} on Hugging Face`,
    repo: {
      id: data?.id || repoId,
      kind,
      author: data?.author || null,
      private: !!data?.private,
      downloads: data?.downloads ?? null,
      likes: data?.likes ?? null,
      lastModified: data?.lastModified || null,
      pipelineTag: data?.pipeline_tag || null,
      tags: (Array.isArray(data?.tags) ? data.tags : [])
        .slice(0, 20)
        .map((t) => String(t).slice(0, 80)),
      url: `https://huggingface.co/${endpoint}/${repoId}`,
    },
  };
}

export async function listSupabaseTables({ url, key }) {
  const origin = supabaseOrigin(url);
  const data = await apiJson(`${origin}/rest/v1/`, {
    label: "Supabase",
    headers: sbHeaders(key),
  });
  const paths =
    data?.paths && typeof data.paths === "object" ? Object.keys(data.paths) : [];
  const tables = paths
    .filter((p) => p.startsWith("/") && p.length > 1 && !p.startsWith("/rpc/"))
    .map((p) => p.slice(1))
    .filter((n) => /^[\w-]+$/.test(n))
    .sort();
  return {
    summary: `${tables.length} table/view path(s) exposed by PostgREST`,
    tables,
  };
}

export async function listSupabaseStorageBuckets({ url, key }) {
  const origin = supabaseOrigin(url);
  const data = await apiJson(`${origin}/storage/v1/bucket`, {
    label: "Supabase",
    headers: sbHeaders(key),
  });
  const buckets = (Array.isArray(data) ? data : []).map((b) => ({
    id: b.id || null,
    name: b.name || null,
    public: !!b.public,
  }));
  return { summary: `${buckets.length} Supabase storage bucket(s)`, buckets };
}

export async function listNeonTables({ connectionString }) {
  const r = await neonSql({
    connectionString,
    query:
      "SELECT table_schema, table_name FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY table_schema, table_name",
    params: [],
  });
  const tables = (r.rows || []).map(
    (row) => `${row.table_schema}.${row.table_name}`,
  );
  return {
    summary: `${tables.length} table(s) in the Neon database`,
    tables,
    rowCount: r.rowCount,
  };
}

export async function getSentryIssue({ token, org, issueId }) {
  if (!String(org || "").trim()) fail("Set SENTRY_ORG on the server to use Sentry.");
  const id = String(issueId || "").trim();
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id))
    fail("Provide a valid Sentry issue id or short id.");
  let targetId = id;
  if (/^[A-Za-z][A-Za-z0-9_-]*-[A-Za-z0-9]+$/.test(id)) {
    try {
      const short = await apiJson(
        `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/shortids/${encodeURIComponent(id)}/`,
        { label: "Sentry", headers: sentryHeaders(token) },
      );
      const gid = short?.groupId || short?.group?.id;
      if (gid) targetId = String(gid);
    } catch {
      targetId = id;
    }
  }
  const i = await apiJson(
    `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/issues/${encodeURIComponent(targetId)}/`,
    { label: "Sentry", headers: sentryHeaders(token) },
  );
  return {
    summary: `Sentry issue ${i?.shortId || id}: ${String(i?.title || "").slice(0, 200)} (${i?.status || "unknown"})`,
    issue: {
      id: String(i?.id || id),
      shortId: i?.shortId || null,
      title: String(i?.title || "").slice(0, 300),
      level: i?.level || null,
      status: i?.status || null,
      count: i?.count ?? null,
      firstSeen: i?.firstSeen || null,
      lastSeen: i?.lastSeen || null,
      culprit: i?.culprit ? String(i.culprit).slice(0, 200) : null,
      project: i?.project?.slug || null,
      url: i?.permalink || null,
    },
  };
}

export async function listCloudflareZones({ token, limit = 20 }) {
  const lim = ghLimitOrFail(limit);
  const zones = await cf(token, `/zones?per_page=${lim}`);
  const mapped = (Array.isArray(zones) ? zones : []).map((z) => ({
    id: z.id,
    name: z.name || null,
    status: z.status || null,
    plan: z.plan?.name || null,
  }));
  return {
    summary: `${mapped.length} Cloudflare zone(s) visible to this token`,
    zones: mapped,
  };
}

export async function listGitHubIssues({ token, owner, repo, state = "open", limit = 20 }) {
  if (!OWNER_RE.test(owner || "") || !REPO_RE.test(repo || ""))
    fail("Invalid GitHub owner/repo. Use the form owner/name.");
  if (!["open", "closed", "all"].includes(state))
    fail("Issue state must be open, closed or all.");
  const perPage = Number(limit);
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 50)
    fail("Limit must be between 1 and 50.");
  const issues = await gh(
    token,
    `/repos/${owner}/${repo}/issues?state=${state}&per_page=${perPage}`,
  );
  const mapped = (Array.isArray(issues) ? issues : []).map((i) => ({
    number: i.number,
    title: String(i.title || "").slice(0, 300),
    state: i.state,
    isPullRequest: !!i.pull_request,
    labels: (i.labels || []).map((l) => String(l.name || l).slice(0, 60)),
    url: i.html_url || null,
  }));
  return {
    summary: `${mapped.length} ${state} issue(s) in ${owner}/${repo}`,
    repo: `${owner}/${repo}`,
    state,
    issues: mapped,
  };
}

// --- Netlify deploys --------------------------------------------------------

export async function deployFilesToNetlify({
  token,
  siteId,
  files,
  pollIntervalMs = 3000,
  timeoutMs = 90000,
  sleep = defaultSleep,
}) {
  if (!String(siteId || "").trim())
    fail("No Netlify site id. The owner can set NETLIFY_SITE_ID on the server, or pass siteId for this deploy.");
  if (Array.isArray(files) && files.length > 50)
    fail("Deploy between 1 and 50 files.");
  const resolved = files;
  let total = 0;
  for (const f of resolved || []) {
    validRepoPath(f.path);
    if (!Buffer.isBuffer(f.content)) fail(`File ${f.path} has no content to deploy.`);
    total += f.content.length;
  }
  if (!resolved?.length) fail("Deploy between 1 and 50 files.");
  if (total > 20_000_000) fail("Deployment is over the 20 MB upload limit. Deploy fewer files.");
  const zip = new Zip();
  for (const f of resolved) zip.addFile(f.path, f.content);
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/zip",
  };
  const created = await apiJson(
    `https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteId)}/deploys`,
    { label: "Netlify", method: "POST", headers, body: zip.toBuffer() },
  );
  const deployId = created.id;
  let url = created.ssl_url || created.url || null;
  if (url && !url.startsWith("http")) url = `https://${url}`;
  let state = String(created.state || created.status || "").toLowerCase();
  const deadline = Date.now() + timeoutMs;
  while (state && state !== "ready" && !["live", "success"].includes(state)) {
    if (["error", "failed", "build_failed"].includes(state))
      fail(`Netlify deployment failed${url ? ` — check ${url} in a moment` : ""}. Check the Netlify dashboard for build logs.`);
    if (Date.now() > deadline)
      fail(`Netlify deployment is still processing after ${Math.round(timeoutMs / 1000)}s${url ? ` — check ${url} in a moment` : ""}.`);
    await sleep(pollIntervalMs);
    const current = await apiJson(`https://api.netlify.com/api/v1/deploys/${encodeURIComponent(deployId)}`, {
      label: "Netlify",
      headers: { Authorization: `Bearer ${token}` },
    });
    state = String(current.state || current.status || "").toLowerCase();
    const nextUrl = current.ssl_url || current.url;
    if (nextUrl) url = nextUrl.startsWith("http") ? nextUrl : `https://${nextUrl}`;
  }
  return {
    deployed: `Deployed to Netlify: ${url || "deployment ready"}`,
    url,
    name: String(siteId),
    files: resolved.map((f) => f.path),
    summary: `Deployed to Netlify${url ? `: ${url}` : ""}`,
  };
}

// --- Render deploys (trigger an existing service's deploy) ------------------

const RENDER_FAILED = new Set(["build_failed", "update_failed", "canceled", "cancelled", "failed", "error", "deactivated", "pre_deploy_failed"]);

export async function deployToRender({
  token,
  serviceId,
  clearCache = false,
  pollIntervalMs = 5000,
  timeoutMs = 100000,
  sleep = defaultSleep,
}) {
  if (!String(serviceId || "").trim())
    fail("No Render service id. The owner can set RENDER_SERVICE_ID on the server, or pass serviceId for this deploy.");
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const base = `https://api.render.com/v1/services/${encodeURIComponent(serviceId)}/deploys`;
  const created = await apiJson(base, {
    label: "Render",
    method: "POST",
    headers,
    body: JSON.stringify({ clearCache: clearCache ? "clear" : "do_not_clear" }),
  });
  let deployId = created?.id || null;
  let status = String(created?.status || "").toLowerCase();
  if (!deployId) {
    const list = await apiJson(base, { label: "Render", headers });
    const first = Array.isArray(list) ? list[0] : null;
    deployId = first?.deploy?.id || first?.id || null;
    status = String(first?.deploy?.status || first?.status || status).toLowerCase();
    if (!deployId)
      fail("Render did not return a deploy id. Check the Render dashboard.");
  }
  const deadline = Date.now() + timeoutMs;
  while (status !== "live") {
    if (RENDER_FAILED.has(status))
      fail(`Render deployment failed (status ${status || "unknown"}). Check the Render dashboard for build logs.`);
    if (Date.now() > deadline)
      fail(`Render deployment is still building after ${Math.round(timeoutMs / 1000)}s (deploy ${deployId || "triggered"}). Check the Render dashboard in a moment.`);
    await sleep(pollIntervalMs);
    const current = await apiJson(`${base}/${encodeURIComponent(deployId)}`, { label: "Render", headers });
    status = String(current.status || "").toLowerCase();
  }
  return {
    deployed: `Deployed on Render (deploy ${deployId})`,
    deployId: deployId || null,
    status,
    summary: `Render deploy ${deployId || ""} is live`.trim(),
  };
}

// --- GitLab projects + commits ----------------------------------------------

const glBase = (base) => (base || gitlabBaseUrl()).replace(/\/+$/, "");
const gl = (token, base, path, options = {}) =>
  apiJson(`${glBase(base)}${path}`, {
    ...options,
    label: "GitLab",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

export async function listGitLabProjects({ token, base, search = "", limit = 20 }) {
  const perPage = Number(limit);
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 50)
    fail("Limit must be between 1 and 50.");
  const params = new URLSearchParams({ membership: "true", per_page: String(perPage) });
  if (String(search || "").trim()) params.set("search", String(search).slice(0, 200));
  const data = await gl(token, base, `/api/v4/projects?${params}`);
  const projects = (Array.isArray(data) ? data : []).map((p) => ({
    path: p.path_with_namespace,
    name: p.name,
    visibility: p.visibility,
    defaultBranch: p.default_branch || null,
    url: p.web_url || null,
  }));
  return {
    summary: `${projects.length} GitLab project(s) found`,
    projects,
  };
}

export async function createGitLabProject({ token, base, name, isPrivate = true }) {
  const clean = String(name || "").trim();
  if (!clean || clean.length > 100 || /^\.|\.\.$/.test(clean))
    fail("Invalid GitLab project name. Use 1–100 characters, not starting or ending with a dot.");
  const created = await gl(token, base, "/api/v4/projects", {
    method: "POST",
    body: JSON.stringify({ name: clean, visibility: isPrivate ? "private" : "public" }),
  });
  const path = created.path_with_namespace || clean;
  return {
    committed: `Created GitLab project ${path}`,
    repo: path,
    url: created.web_url || null,
    urls: created.web_url ? [created.web_url] : [],
    summary: `Created GitLab project ${path}`,
  };
}

export async function commitFilesToGitLab({ token, base, project, branch, message, files }) {
  const target = String(project || "").trim();
  if (!(/^\d+$/.test(target) || /^[\w.-]+(?:\/[\w.-]+)+$/.test(target)))
    fail("Invalid GitLab project. Use a path like group/subgroup/repo or its numeric id.");
  if (!Array.isArray(files) || !files.length || files.length > 100)
    fail("Commit between 1 and 100 files.");
  for (const f of files) {
    validRepoPath(f.path);
    if (!Buffer.isBuffer(f.content) || f.content.length > 900000)
      fail(`File ${f.path} is too large for a direct commit (900 KB limit). Split it or commit a smaller entry point.`);
  }
  const pid = encodeURIComponent(target);
  const info = await gl(token, base, `/api/v4/projects/${pid}`);
  const defaultBranch = info.default_branch;
  if (!defaultBranch) fail("Could not determine the GitLab project default branch.");
  const targetBranch = String(branch || "").trim() || defaultBranch;
  if (targetBranch !== defaultBranch) {
    let exists = true;
    try {
      await gl(token, base, `/api/v4/projects/${pid}/repository/branches/${encodeURIComponent(targetBranch)}`);
    } catch {
      exists = false;
    }
    if (!exists)
      await gl(token, base, `/api/v4/projects/${pid}/repository/branches`, {
        method: "POST",
        body: JSON.stringify({ branch: targetBranch, ref: defaultBranch }),
      });
  }
  const urls = [];
  for (const f of files) {
    const filePath = f.path.split("/").map(encodeURIComponent).join("%2F");
    const apiPath = `/api/v4/projects/${pid}/repository/files/${filePath}`;
    let exists = true;
    try {
      await gl(token, base, `${apiPath}?ref=${encodeURIComponent(targetBranch)}`, { method: "GET" });
    } catch {
      exists = false;
    }
    const saved = await gl(token, base, apiPath, {
      method: exists ? "PUT" : "POST",
      body: JSON.stringify({
        branch: targetBranch,
        content: f.content.toString("base64"),
        encoding: "base64",
        commit_message: message,
      }),
    });
    if (saved?.web_url) urls.push(saved.web_url);
  }
  return {
    committed: `Committed ${files.length} file(s) to ${target}@${targetBranch}`,
    repo: target,
    branch: targetBranch,
    files: files.map((f) => f.path),
    urls,
    summary: `Committed ${files.length} file(s) to ${target}@${targetBranch}`,
  };
}

// --- Supabase (server service-role key; PostgREST) --------------------------
// The service-role key lives only in server env (SUPABASE_SERVICE_ROLE_KEY)
// and bypasses row-level security, so these tools are owner-configured
// only — never accept a key from chat/model input.

const SB_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const sbIdentifier = (value, label) => {
  const v = String(value || "").trim();
  if (!SB_IDENTIFIER.test(v))
    fail(`Invalid ${label}. Use letters, digits and underscores, starting with a letter or underscore.`);
  return v;
};
const SB_OPS = new Set(["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike"]);

function supabaseOrigin(urlValue) {
  let u;
  try {
    u = new URL(urlValue);
  } catch {
    fail("SUPABASE_URL is not configured correctly on the server.");
  }
  if (u.protocol !== "https:") fail("SUPABASE_URL must be an https URL on the server.");
  return u.origin;
}
const sbHeaders = (key, extra = {}) => ({
  apikey: key,
  ...(/^sb_/.test(key || "") ? {} : { Authorization: `Bearer ${key}` }),
  Accept: "application/json",
  ...extra,
});

export async function querySupabaseTable({
  url,
  key,
  table,
  select = "*",
  filterColumn,
  filterOperator = "eq",
  filterValue,
  orderBy,
  orderDirection = "asc",
  limit = 50,
  offset = 0,
}) {
  const origin = supabaseOrigin(url);
  const tableName = sbIdentifier(table, "table");
  const columnsRaw = String(select || "*").trim() || "*";
  const columns =
    columnsRaw === "*"
      ? "*"
      : columnsRaw.split(",").map((c) => sbIdentifier(c, "column")).join(",");
  const params = new URLSearchParams({ select: columns });
  if (String(filterColumn || "").trim()) {
    const col = sbIdentifier(filterColumn, "filter column");
    const op = String(filterOperator || "eq");
    if (!SB_OPS.has(op)) fail("Unsupported filter operator. Use eq, neq, gt, gte, lt, lte, like or ilike.");
    params.set(col, `${op}.${String(filterValue ?? "")}`);
  }
  if (String(orderBy || "").trim()) {
    const col = sbIdentifier(orderBy, "order column");
    params.set("order", `${col}.${orderDirection === "desc" ? "desc" : "asc"}`);
  }
  const lim = Number(limit);
  const off = Number(offset);
  if (!Number.isInteger(lim) || lim < 1 || lim > 100) fail("Limit must be between 1 and 100.");
  if (!Number.isInteger(off) || off < 0 || off > 10000) fail("Offset must be between 0 and 10000.");
  const data = await apiJson(`${origin}/rest/v1/${tableName}?${params}`, {
    label: "Supabase",
    headers: sbHeaders(key, { Prefer: "count=exact", Range: `${off}-${off + lim - 1}` }),
  });
  const rows = Array.isArray(data) ? data.slice(0, lim) : [];
  return {
    summary: `${rows.length} row(s) from ${tableName}`,
    table: tableName,
    count: rows.length,
    rows,
  };
}

export async function insertSupabaseRows({ url, key, table, rows }) {
  const origin = supabaseOrigin(url);
  const tableName = sbIdentifier(table, "table");
  if (!Array.isArray(rows) || !rows.length || rows.length > 20)
    fail("Insert between 1 and 20 rows.");
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row))
      fail("Each row must be a JSON object of column values.");
  }
  const data = await apiJson(`${origin}/rest/v1/${tableName}`, {
    label: "Supabase",
    method: "POST",
    headers: sbHeaders(key, {
      "Content-Type": "application/json",
      Prefer: "return=representation",
    }),
    body: JSON.stringify(rows),
  });
  const inserted = Array.isArray(data) ? data.slice(0, 20) : [];
  return {
    summary: `Inserted ${rows.length} row(s) into ${tableName}`,
    table: tableName,
    count: rows.length,
    rows: inserted,
  };
}

// --- Neon Postgres (serverless HTTP SQL endpoint) -----------------------------

export function neonEndpointHost(connectionString) {
  let host;
  try {
    host = new URL(connectionString).hostname;
  } catch {
    fail("NEON_CONNECTION_STRING on the server is not a valid connection URL.");
  }
  return host.replace("-pooler.", ".");
}

export async function neonSql({ connectionString, query, params = [] }) {
  const cs = String(connectionString || "").trim();
  if (!cs) fail("Neon is not configured on the server. Set NEON_CONNECTION_STRING.");
  const text = String(query || "").trim().replace(/;+\s*$/, "");
  if (!text) fail("Provide a SQL query.");
  if (text.includes(";"))
    fail("Run one SQL statement at a time, without semicolons inside the query. Use $1, $2… placeholders with params for values.");
  if (!Array.isArray(params) || params.length > 20)
    fail("Provide at most 20 query parameters.");
  for (const p of params) {
    if (!(p === null || ["string", "number", "boolean"].includes(typeof p)))
      fail("Query parameters must be strings, numbers, booleans or null.");
  }
  const endpointHost = neonEndpointHost(cs);
  const body = await apiJson(`https://${endpointHost}/sql`, {
    label: "Neon",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Neon-Connection-String": cs,
    },
    body: JSON.stringify({ query: text, params }),
  });
  const rows = Array.isArray(body?.rows) ? body.rows.slice(0, 200) : [];
  return {
    summary: `Neon returned ${rows.length} row(s)`,
    rowCount: body?.rowCount ?? rows.length,
    fields: (body?.fields || []).map((f) => f.name),
    rows,
  };
}

// --- Sentry issues ------------------------------------------------------------

const sentryHeaders = (token) => ({ Authorization: `Bearer ${token}` });

export async function listSentryIssues({ token, org, query = "is:unresolved", limit = 20 }) {
  if (!String(org || "").trim()) fail("Set SENTRY_ORG on the server to use Sentry.");
  const lim = Number(limit);
  if (!Number.isInteger(lim) || lim < 1 || lim > 50) fail("Limit must be between 1 and 50.");
  const params = new URLSearchParams({ query: String(query || "is:unresolved").slice(0, 200) });
  const data = await apiJson(
    `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/issues/?${params}`,
    { label: "Sentry", headers: sentryHeaders(token) },
  );
  const issues = (Array.isArray(data) ? data : []).slice(0, lim).map((i) => ({
    id: String(i.id),
    shortId: i.shortId || null,
    title: String(i.title || "").slice(0, 300),
    level: i.level || null,
    count: i.count ?? null,
    lastSeen: i.lastSeen || null,
    culprit: i.culprit ? String(i.culprit).slice(0, 200) : null,
    url: i.permalink || null,
  }));
  return {
    summary: `${issues.length} Sentry issue(s)`,
    issues,
  };
}

export async function resolveSentryIssue({ token, org, issueId }) {
  if (!String(org || "").trim()) fail("Set SENTRY_ORG on the server to use Sentry.");
  const id = String(issueId || "").trim();
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) fail("Provide a valid Sentry issue id or short id.");
  // Short IDs (e.g. MY-PROJECT-1) are not accepted by the update endpoint:
  // resolve them to the numeric group id first (current Sentry API).
  // Numeric ids skip resolution. If resolution fails, fall back to the id
  // as given — the update call will surface any real error.
  let targetId = id;
  if (/^[A-Za-z][A-Za-z0-9_-]*-[A-Za-z0-9]+$/.test(id)) {
    try {
      const short = await apiJson(
        `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/shortids/${encodeURIComponent(id)}/`,
        { label: "Sentry", headers: sentryHeaders(token) },
      );
      const gid = short?.groupId || short?.group?.id;
      if (gid) targetId = String(gid);
    } catch {
      targetId = id;
    }
  }
  const data = await apiJson(
    `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/issues/${encodeURIComponent(targetId)}/`,
    {
      label: "Sentry",
      method: "PUT",
      headers: { ...sentryHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "resolved" }),
    },
  );
  return {
    summary: `Resolved Sentry issue ${data?.shortId || id}`,
    issue: { id: String(data?.id || id), shortId: data?.shortId || null, status: data?.status || "resolved" },
  };
}

// --- Cloudflare DNS -------------------------------------------------------------

const CF_TYPES = new Set(["A", "AAAA", "CNAME", "TXT", "MX", "NS", "SRV", "CAA"]);
const cfZone = (zoneId) => {
  const z = String(zoneId || "").trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(z))
    fail("Provide a valid Cloudflare zone id (the owner can set CLOUDFLARE_ZONE_ID as the default).");
  return z;
};

async function cf(token, path, options = {}) {
  const body = await apiJson(`https://api.cloudflare.com/client/v4${path}`, {
    ...options,
    label: "Cloudflare",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (body && body.success === false)
    fail(`Cloudflare request failed: ${body.errors?.[0]?.message || "unknown error"}`);
  return body?.result;
}

const cfRecord = (r) => ({
  id: r.id,
  name: r.name,
  type: r.type,
  content: String(r.content || "").slice(0, 500),
  ttl: r.ttl,
  proxied: !!r.proxied,
});

export async function listCloudflareDns({ token, zoneId, type, name, limit = 50 }) {
  const zone = cfZone(zoneId);
  const lim = Number(limit);
  if (!Number.isInteger(lim) || lim < 1 || lim > 100) fail("Limit must be between 1 and 100.");
  const params = new URLSearchParams({ per_page: String(lim) });
  if (type) {
    const t = String(type).toUpperCase();
    if (!CF_TYPES.has(t)) fail("DNS type must be one of A, AAAA, CNAME, TXT, MX, NS, SRV, CAA.");
    params.set("type", t);
  }
  if (String(name || "").trim()) params.set("name", String(name).slice(0, 255));
  const data = await cf(token, `/zones/${encodeURIComponent(zone)}/dns_records?${params}`);
  const records = (Array.isArray(data) ? data : []).map(cfRecord);
  return {
    summary: `${records.length} DNS record(s)`,
    records,
  };
}

export async function upsertCloudflareDns({ token, zoneId, name, type, content, ttl = 1 }) {
  const zone = cfZone(zoneId);
  const t = String(type || "").toUpperCase();
  if (!CF_TYPES.has(t)) fail("DNS type must be one of A, AAAA, CNAME, TXT, MX, NS, SRV, CAA.");
  const recordName = String(name || "").trim();
  if (!recordName || recordName.length > 255 || /\s/.test(recordName))
    fail("Provide a DNS record name like www or api.example.com, without spaces.");
  const recordContent = String(content || "").trim();
  if (!recordContent || recordContent.length > 1000)
    fail("Provide DNS record content (the address or target) up to 1000 characters.");
  const ttlValue = Number(ttl);
  if (!Number.isInteger(ttlValue) || !(ttlValue === 1 || (ttlValue >= 60 && ttlValue <= 86400)))
    fail("TTL must be 1 (automatic) or between 60 and 86400 seconds.");
  const existing = await cf(
    token,
    `/zones/${encodeURIComponent(zone)}/dns_records?per_page=1&name=${encodeURIComponent(recordName)}&type=${t}`,
  );
  const current = Array.isArray(existing) ? existing[0] : null;
  const payload = { name: recordName, type: t, content: recordContent, ttl: ttlValue };
  if (current && ["A", "AAAA", "CNAME"].includes(t)) payload.proxied = !!current.proxied;
  const saved = current
    ? await cf(token, `/zones/${encodeURIComponent(zone)}/dns_records/${encodeURIComponent(current.id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      })
    : await cf(token, `/zones/${encodeURIComponent(zone)}/dns_records`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
  const action = current ? "updated" : "created";
  return {
    summary: `${action} DNS ${t} ${recordName}`,
    record: saved ? cfRecord(saved) : { name: recordName, type: t, content: recordContent },
  };
}

// --- Hugging Face models / datasets / spaces -------------------------------------

const HF_KINDS = { model: "models", dataset: "datasets", space: "spaces" };

export async function hfSearch({ token, kind = "model", query = "", limit = 20 }) {
  const endpoint = HF_KINDS[kind];
  if (!endpoint) fail("Kind must be model, dataset or space.");
  const lim = Number(limit);
  if (!Number.isInteger(lim) || lim < 1 || lim > 50) fail("Limit must be between 1 and 50.");
  const params = new URLSearchParams({ limit: String(lim) });
  if (String(query || "").trim()) params.set("search", String(query).slice(0, 200));
  const data = await apiJson(`https://huggingface.co/api/${endpoint}?${params}`, {
    label: "Hugging Face",
    headers: { Authorization: `Bearer ${token}` },
  });
  const results = (Array.isArray(data) ? data : []).slice(0, lim).map((r) => ({
    id: String(r.id || "").slice(0, 200),
    author: r.author || null,
    downloads: r.downloads ?? null,
    likes: r.likes ?? null,
    pipelineTag: r.pipeline_tag || null,
    lastModified: r.lastModified || null,
  }));
  return {
    summary: `Found ${results.length} ${kind}(s)`,
    kind,
    results,
  };
}

export async function createHuggingFaceRepo({ token, name, type = "model", isPrivate = false }) {
  if (!HF_KINDS[type]) fail("Type must be model, dataset or space.");
  const repoName = String(name || "").trim();
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(repoName) || /(^|\/)\.\.?(\/|$)/.test(repoName))
    fail("Invalid Hugging Face repo name. Use name or owner/name with letters, digits, dots, hyphens or underscores.");
  const data = await apiJson("https://huggingface.co/api/repos/create", {
    label: "Hugging Face",
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ type, repo_id: repoName, private: !!isPrivate }),
  });
  const repoId = data?.id || repoName;
  const url = typeof data?.url === "string" && data.url.startsWith("https://huggingface.co") ? data.url : null;
  return {
    committed: `Created Hugging Face ${type} repo ${repoId}`,
    repo: repoId,
    url,
    urls: url ? [url] : [],
    summary: `Created Hugging Face ${type} repo ${repoId}`,
  };
}

// Resolve tool file references against inline content or files already in
// this conversation (the `available` map the turn loop maintains).
// Sensitive-looking ZIP entries never commit to a repo, mirroring
// the browser-side policy in public/archive-policy.mjs.
const ZIP_SENSITIVE = /(?:^|[\\/])(?:\.env(?:\..*)?|\.npmrc|\.netrc|\.pypirc|\.ssh|\.aws|\.gnupg|id_(?:rsa|ed25519|dsa|ecdsa)(?:\..*)?|(?:[^/]*[-_.])?(?:credentials?|secrets?|private[-_]?key|service[-_]?account|api[-_]?key|tokens?)(?:[-_.][^/]*)?|[^/]+\.(?:pem|key|p12|pfx|jks|keystore))(?:[\\/]|$)/i;

// Unpack a ZIP buffer into commit-ready files: entry bytes preserved
// (binary-safe), optional text edits replace entries by exact path,
// sensitive entries are skipped and reported. All limits are checked
// before anything is committed, so a bad archive fails clean.
export function zipToCommitFiles(buffer, edits = []) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b)
    fail("That is not a ZIP archive. Provide a .zip file or download link.");
  const info = inspectZip(buffer);
  const editMap = new Map();
  for (const e of edits) {
    const path = validRepoPath(e.path);
    if (editMap.has(path)) fail(`Duplicate edit for ${path}.`);
    editMap.set(path, Buffer.from(String(e.content ?? ""), "utf8"));
  }
  const files = [];
  const skipped = [];
  for (const item of info.items) {
    if (item.type === "directory") continue;
    const path = validRepoPath(item.name);
    if (ZIP_SENSITIVE.test(path)) {
      skipped.push(path);
      continue;
    }
    const content = editMap.has(path)
      ? editMap.get(path)
      : openZipEntry(buffer, item.name);
    if (content.length > 900000)
      fail(
        `"${path}" is ${content.length} bytes; the per-file commit limit is 900 KB.`,
      );
    files.push({ path, content });
  }
  for (const path of editMap.keys())
    if (!files.some((f) => f.path === path))
      fail(
        `Edit targets "${path}", which is not a committable file in this ZIP (missing or sensitive).`,
      );
  if (files.length > 100)
    fail(
      `This ZIP has ${files.length} committable files; the limit is 100 per commit. Commit a subfolder ZIP instead.`,
    );
  if (!files.length)
    fail(
      "This ZIP contains no committable files (empty, or everything in it is sensitive).",
    );
  return { files, skipped };
}

export function resolveConnectorFiles(refs, available) {
  if (!Array.isArray(refs) || !refs.length || refs.length > 100)
    fail("Provide between 1 and 100 files.");
  return refs.map((ref) => {
    const path = validRepoPath(ref.path || ref.name);
    if (typeof ref.content === "string" && ref.content) {
      const content = Buffer.from(ref.content, "utf8");
      if (content.length > 900000)
        fail(`File ${path} exceeds the 900 KB connector limit. Create it in smaller pieces with create_file.`);
      return { path, content };
    }
    const content = available?.get(ref.name);
    if (!content)
      fail(
        `"${ref.name}" is not among this conversation's files. Create it first with create_file (that exact name), or refer to a file shown in the Files panel.`,
      );
    return { path, content: Buffer.isBuffer(content) ? content : Buffer.from(content) };
  });
}

const fileRefSchema = {
  type: "object",
  properties: {
    name: string(180),
    path: { type: "string", maxLength: 300 },
    content: { type: "string", maxLength: 900000 },
  },
  required: ["name"],
  additionalProperties: false,
};
const filesSchema = {
  type: "array",
  minItems: 1,
  maxItems: 100,
  items: fileRefSchema,
};

// --- Write confirmations (server-enforced) ------------------------------------
// Every mutating connector tool goes through gateWrite(): files/target are
// resolved first, then a pending approval is stored binding the exact
// tool + arguments (file contents hashed in), an approval_required event
// is emitted for the UI confirmation card, and NOTHING executes. The
// stored execute() runs only when POST /api/connectors/approve consumes
// the single-use id; that endpoint accepts no arguments, so an approval
// cannot be replayed or altered. Approvals expire after 5 minutes.
// The primary path is a stateless HMAC-signed token carrying the exact
// intent, so approval works on any server instance (hosted serverless
// runs chat and approve on different instances); oversized intents fall
// back to the in-memory store. A prompt instruction alone is never the
// enforcement; this gate is.

export const APPROVAL_TTL_MS = 5 * 60 * 1000;
const approvalStore = new Map();

const clip = (value, max) => {
  const text = String(value ?? "");
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
};
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value).sort().map((k) => [k, canonical(value[k])]),
    );
  return value ?? null;
}

// Hash of the exact arguments plus each resolved file's path and content,
// so changing any file byte or argument changes the approval identity.
export function approvalHash(toolName, args, files = []) {
  const filePart = files.map(
    (f) => `${f.path}:${f.content.length}:${sha256(f.content)}`,
  );
  return sha256(
    JSON.stringify({ tool: toolName, args: canonical(args), files: filePart }),
  );
}

const fileChangeLines = (files) =>
  files.map(
    (f) => `${f.path} (${f.content.length} bytes, sha256 ${sha256(f.content).slice(0, 12)})`,
  );

function pruneApprovals(now = Date.now()) {
  for (const [id, record] of approvalStore)
    if (record.expiresAt <= now) approvalStore.delete(id);
}

export function createApproval({ toolName, target, changes, argsHash, execute, ttlMs = APPROVAL_TTL_MS }) {
  pruneApprovals();
  if (approvalStore.size >= 20)
    fail("Too many pending confirmations. Approve or reject one first, then retry.");
  const id = randomUUID();
  const record = {
    id,
    tool: toolName,
    target,
    changes,
    argsHash,
    execute,
    expiresAt: Date.now() + ttlMs,
  };
  approvalStore.set(id, record);
  return {
    id,
    tool: toolName,
    target,
    changes,
    argsHash: argsHash.slice(0, 12),
    expiresAt: new Date(record.expiresAt).toISOString(),
  };
}

// Rejecting an already-gone confirmation still guarantees the outcome
// the user asked for — the action did not and cannot run — so reject
// succeeds with an honest note instead of an error. (Cards left over
// from earlier sessions/deploys land here; approve still fails loudly.)
function approvalGone() {
  return {
    rejected: true,
    alreadyGone: true,
    summary: "Rejected — that confirmation was already gone, so nothing ran.",
  };
}

export async function consumeApproval(id, decision) {
  const key = String(id || "");
  if (key.includes(".")) return consumeTokenApproval(key, decision);
  const record = approvalStore.get(key);
  if (!record) {
    if (decision === "reject") return approvalGone();
    fail("This confirmation is from an earlier session and is no longer stored on this server. Ask Nexus to prepare the action again.");
  }
  approvalStore.delete(record.id); // single-use, even if execution fails
  if (record.expiresAt <= Date.now()) {
    if (decision === "reject") return approvalGone();
    fail("This confirmation expired before it was used. Ask Nexus to prepare the action again.");
  }
  if (decision === "reject")
    return { rejected: true, tool: record.tool, target: record.target, summary: "Rejected — nothing was changed." };
  const result = await record.execute();
  return { approved: true, tool: record.tool, target: record.target, result };
}

// --- Stateless signed approvals (cross-instance) --------------------------
// The token carries the exact intent (tool, args, resolved file contents)
// plus target/changes/hash/expiry, HMAC-signed with a key derived from
// NEXUS_ACCESS_KEY (required in production and identical on every
// instance), so any instance can verify and execute it — the hosted
// approve click works even when chat and approve land on different
// serverless instances. Tampering breaks the signature, expiry is inside
// the signed payload, and a per-instance used-id set makes tokens
// single-use per instance (the only caller is the access-key holder,
// who could simply ask again anyway). Oversized intents fall back to
// the in-memory store above.
const MAX_APPROVAL_TOKEN_CHARS = 3_500_000;
const usedApprovalIds = new Set();
let ephemeralApprovalSecret = null;

function approvalSecret() {
  // Dedicated secret preferred (set NEXUS_APPROVAL_SECRET in production so
  // approval signatures survive a NEXUS_ACCESS_KEY rotation and vice versa).
  // Falls back to the access key, then an ephemeral per-process secret (dev).
  const dedicated = (process.env.NEXUS_APPROVAL_SECRET || "").trim();
  const key = dedicated || (process.env.NEXUS_ACCESS_KEY || "").trim();
  if (key)
    return createHash("sha256").update(`nexus-approval-v1:${key}`).digest();
  ephemeralApprovalSecret ??= randomBytes(32);
  return ephemeralApprovalSecret;
}
function signApprovalPayload(payloadB64) {
  return createHmac("sha256", approvalSecret())
    .update(payloadB64)
    .digest("base64url");
}
function markApprovalUsed(jti) {
  usedApprovalIds.add(jti);
  while (usedApprovalIds.size > 1000)
    usedApprovalIds.delete(usedApprovalIds.values().next().value);
}

// Single-use that survives the instance that minted the token: when the
// accounts database exists, the jti is claimed there atomically — one
// insert-or-nothing — before anything executes, so a confirmation cannot be
// replayed on another serverless instance or after a deploy inside its
// five-minute life. Three outcomes matter:
//   claimed      the row is ours, the write may run
//   reused       another use already holds it, refuse
//   unrecorded   the store answered and refused us, so refuse the write:
//                executing without the record is exactly what a replay needs
// A store that cannot be reached at all is different: every database feature
// is down, and refusing would lock the owner out of their own click, so that
// one case degrades to the per-instance set with a log line (the token holder
// is the access-key holder, who can simply ask Nexus again).
const TRANSPORT_ERROR =
  /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|timeout exceeded when trying to connect|Connection terminated|connect ECONN/i;
const unreachable = (err) =>
  TRANSPORT_ERROR.test(`${err?.code || ""} ${err?.message || ""}`);

let approvalUseStore = null;
export function setApprovalUseStore(store) {
  approvalUseStore = store || null; // tests
}

async function claimApprovalUse(jti) {
  if (approvalUseStore) {
    try {
      if (!approvalUseStore.enabled()) return "unavailable";
      const outcome = await approvalUseStore.claim(String(jti));
      return outcome === "reused" ? "reused" : "claimed";
    } catch (err) {
      console.warn(`[approvals] durable single-use refused: ${err?.message || err}`);
      // an injected store is authoritative: it said no
      return "unrecorded";
    }
  }
  let db;
  try {
    db = await import("./db.mjs");
  } catch {
    return "unavailable";
  }
  if (!db.accountsEnabled()) return "unavailable";
  try {
    const { rows } = await db.dbQuery(
      `INSERT INTO nexus_approval_uses (jti) VALUES ($1)
       ON CONFLICT (jti) DO NOTHING
       RETURNING jti`,
      [String(jti)],
    );
    if (Math.random() < 0.02)
      await db
        .dbQuery("DELETE FROM nexus_approval_uses WHERE used_at < now() - interval '1 day'")
        .catch(() => {});
    return rows.length ? "claimed" : "reused";
  } catch (err) {
    console.warn(`[approvals] durable single-use unavailable: ${err?.message || err}`);
    return unreachable(err) ? "unavailable" : "unrecorded";
  }
}

// Executors reconstructed from a verified token intent. Each mirrors the
// closure its tool wrapper passes to gateWrite(), reading tokens from
// the server env at execution time (never from the client).
const WRITE_EXECUTORS = {
  create_github_repo: ({ args }) =>
    createGitHubRepo({
      token: githubToken(),
      name: args.name,
      isPrivate: !!args.private,
    }),
  commit_to_github: ({ args, files }) => {
    const target = parseRepo(args.repo) || defaultGithubRepo();
    if (!target)
      fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
    return commitFiles({
      token: githubToken(),
      ...target,
      branch: args.branch,
      message: (args.message || "Update files via Nexus").slice(0, 200),
      files,
    });
  },
  commit_zip_to_github: ({ args, files }) => {
    const target = parseRepo(args.repo) || defaultGithubRepo();
    if (!target)
      fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
    return commitFiles({
      token: githubToken(),
      ...target,
      branch: args.branch,
      message: (args.message || "Update files via Nexus").slice(0, 200),
      files,
    });
  },
  create_github_issue: ({ args }) => {
    const target = parseRepo(args.repo) || defaultGithubRepo();
    if (!target)
      fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
    return createGitHubIssue({
      token: githubToken(),
      ...target,
      title: args.title,
      body: args.body,
      labels: args.labels,
    });
  },
  fork_github_repo: ({ args }) => {
    const target = parseRepo(args.repo) || defaultGithubRepo();
    if (!target)
      fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
    return forkGitHubRepo({
      token: githubToken(),
      ...target,
      organization: args.organization,
    });
  },
  deploy_to_vercel: ({ args, files }) =>
    deployFiles({
      token: vercelToken(),
      teamId: vercelTeamId(),
      name: args.name,
      files,
    }),
  deploy_to_netlify: ({ args, files }) =>
    deployFilesToNetlify({
      token: netlifyToken(),
      siteId: args.siteId || netlifySiteId(),
      files,
    }),
  create_gitlab_project: ({ args }) =>
    createGitLabProject({
      token: gitlabToken(),
      name: args.name,
      isPrivate: args.private !== false,
    }),
  commit_to_gitlab: ({ args, files }) =>
    commitFilesToGitLab({
      token: gitlabToken(),
      project: args.project,
      branch: args.branch,
      message: (args.message || "Update files via Nexus").slice(0, 200),
      files,
    }),
  supabase_insert: ({ args }) =>
    insertSupabaseRows({
      url: supabaseUrl(),
      key: supabaseServiceKey(),
      table: args.table,
      rows: args.rows,
    }),
  neon_sql: ({ args }) =>
    neonSql({
      connectionString: neonConnectionString(),
      query: args.query,
      params: args.params || [],
    }),
  cloudflare_upsert_dns: ({ args }) =>
    upsertCloudflareDns({
      token: cloudflareToken(),
      zoneId: args.zoneId || cloudflareZoneId(),
      name: args.name,
      type: args.type,
      content: args.content,
      ttl: args.ttl ?? 1,
    }),
  sentry_resolve_issue: ({ args }) =>
    resolveSentryIssue({
      token: sentryToken(),
      org: sentryOrg(),
      issueId: args.issueId,
    }),
  deploy_to_render: ({ args }) =>
    deployToRender({
      token: renderToken(),
      serviceId: args.serviceId || renderServiceId(),
      clearCache: !!args.clearCache,
    }),
  hf_create_repo: ({ args }) =>
    createHuggingFaceRepo({
      token: huggingFaceToken(),
      name: args.name,
      type: args.type || "model",
      isPrivate: !!args.private,
    }),
};

function createTokenApproval({ toolName, args, files, target, changes, argsHash }) {
  if (!WRITE_EXECUTORS[toolName]) return null;
  const intent = {
    v: 1,
    jti: randomUUID(),
    tool: toolName,
    args,
    files: files.map((f) => ({
      path: f.path,
      content: Buffer.from(f.content).toString("base64"),
    })),
    target,
    changes,
    argsHash,
    exp: Date.now() + APPROVAL_TTL_MS,
  };
  const payload = Buffer.from(JSON.stringify(intent), "utf8").toString("base64url");
  const token = `${payload}.${signApprovalPayload(payload)}`;
  if (token.length > MAX_APPROVAL_TOKEN_CHARS) return null;
  return {
    id: token,
    tool: toolName,
    target,
    changes,
    argsHash: argsHash.slice(0, 12),
    expiresAt: new Date(intent.exp).toISOString(),
  };
}

async function consumeTokenApproval(token, decision) {
  if (!["approve", "reject"].includes(decision))
    fail("Provide decision 'approve' or 'reject'.");
  // For reject, every invalid state collapses to approvalGone(): the
  // user's intent ("don't run it") is already guaranteed. For approve,
  // each state fails with its own specific message.
  const bad = (message) => {
    if (decision === "reject") return approvalGone();
    fail(message);
  };
  const INVALID =
    "This confirmation link is invalid — it doesn't match what Nexus prepared. Ask Nexus to prepare the action again.";
  const dot = token.lastIndexOf(".");
  const payload = dot > 0 ? token.slice(0, dot) : "";
  const signature = dot > 0 ? token.slice(dot + 1) : "";
  const expected = Buffer.from(signApprovalPayload(payload));
  const given = Buffer.from(signature);
  if (!payload || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    const r = bad(INVALID);
    if (r) return r;
  }
  let intent;
  try {
    intent = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    const r = bad(INVALID);
    if (r) return r;
  }
  if (!intent || typeof intent !== "object" || !WRITE_EXECUTORS[intent.tool]) {
    const r = bad(INVALID);
    if (r) return r;
  }
  const ALREADY =
    "This confirmation was already used, so it can't run twice. Ask Nexus to prepare the action again if you still want it done.";
  if (usedApprovalIds.has(intent.jti)) {
    const r = bad(ALREADY);
    if (r) return r;
  }
  const claim = await claimApprovalUse(intent.jti);
  if (claim === "reused") {
    const r = bad(ALREADY);
    if (r) return r;
  }
  if (claim === "unrecorded" && decision !== "reject") {
    const r = bad(
      "Nexus could not record this confirmation, so the action did not run. Nothing was changed — try again in a moment.",
    );
    if (r) return r;
  }
  markApprovalUsed(intent.jti); // single-use, even if execution fails
  if (!intent.exp || intent.exp <= Date.now()) {
    const r = bad("This confirmation expired before it was used. Ask Nexus to prepare the action again.");
    if (r) return r;
  }
  if (decision === "reject")
    return { rejected: true, tool: intent.tool, target: intent.target, summary: "Rejected — nothing was changed." };
  const files = (intent.files || []).map((f) => ({
    path: f.path,
    content: Buffer.from(f.content || "", "base64"),
  }));
  const result = await WRITE_EXECUTORS[intent.tool]({ args: intent.args || {}, files });
  return { approved: true, tool: intent.tool, target: intent.target, result };
}

// Tool -> owning connector, so the client can apply that connector's
// auto-approve preference when a confirmation card would appear.
const TOOL_CONNECTOR = {
  create_github_repo: "github",
  commit_to_github: "github",
  commit_zip_to_github: "github",
  create_github_issue: "github",
  fork_github_repo: "github",
  deploy_to_vercel: "vercel",
  deploy_to_netlify: "netlify",
  commit_to_gitlab: "gitlab",
  create_gitlab_project: "gitlab",
  supabase_insert: "supabase",
  neon_sql: "neon",
  cloudflare_upsert_dns: "cloudflare",
  sentry_resolve_issue: "sentry",
  deploy_to_render: "render",
  hf_create_repo: "huggingface",
};

async function gateWrite({ toolName, args, files = [], target, changes, emit }, execute) {
  const argsHash = approvalHash(toolName, args, files);
  const approval =
    createTokenApproval({ toolName, args, files, target, changes, argsHash }) ||
    createApproval({ toolName, target, changes, argsHash, execute });
  // The client may skip the card only when the user enabled
  // auto-approve for this connector. Arbitrary SQL is never
  // auto-approvable: a statement can delete or drop data.
  approval.connector = TOOL_CONNECTOR[toolName] || null;
  approval.autoApprovable = toolName !== "neon_sql";
  emit?.({ approval_required: approval });
  return {
    approval_required: true,
    approvalId: approval.id,
    tool: toolName,
    target,
    changes,
    expiresAt: approval.expiresAt,
    summary: `Confirmation required before ${toolName}: ${target}. Nothing was changed yet.`,
    instruction:
      "Do not claim the action happened. Tell the user to review the confirmation card and click Approve or Reject. The action runs only after approval, for exactly the changes shown.",
  };
}

// Classify a Neon statement. Only allowlisted read shapes run without
// approval; anything else (writes, DDL, data-modifying CTEs, SELECT INTO,
// EXPLAIN ANALYZE, volatile sequence functions, unknown starters) is a
// write and must pass gateWrite(). Strings/comments are stripped first so
// keywords inside literals cannot disguise or falsely trigger a write.
export function classifyNeonSql(query) {
  const text = String(query || "")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/\$[A-Za-z_][\w]*\$[\s\S]*?\$[A-Za-z_][\w]*\$/g, "''")
    .replace(/\$\$[\s\S]*?\$\$/g, "''");
  const words = text.toUpperCase().match(/[A-Z_][A-Z0-9_]*/g) || [];
  const first = words[0] || "";
  const WRITE_WORDS = new Set([
    "INSERT", "UPDATE", "DELETE", "MERGE", "TRUNCATE", "CREATE", "ALTER",
    "DROP", "GRANT", "REVOKE", "COPY", "CALL", "DO", "VACUUM", "REINDEX",
    "CLUSTER", "LOCK", "SET",
  ]);
  const hasWriteWord = words.some((w) => WRITE_WORDS.has(w));
  if (first === "SELECT" || first === "VALUES" || first === "TABLE") {
    if (first === "SELECT" && words.includes("INTO")) return "write";
    if (words.some((w) => ["NEXTVAL", "SETVAL"].includes(w))) return "write";
    return "read";
  }
  if (first === "EXPLAIN")
    return words.includes("ANALYZE") || hasWriteWord ? "write" : "read";
  if (first === "WITH") return hasWriteWord ? "write" : "read";
  if (first === "SHOW" || first === "BEGIN" || first === "COMMIT" || first === "ROLLBACK")
    return first === "SHOW" ? "read" : "write";
  return "write";
}

export function connectorTools() {
  const tools = [];
  if (githubToken()) {
    tools.push(
      tool(
        "list_github_releases",
        "List releases of a GitHub repository. Pass repo as owner/name (owner optional). (read-only).",
        {
          owner: string(100),
          repo: string(200),
          limit: { type: "number" },
        },
        ["repo"],
        async ({ owner, repo, limit }) => {
          let o = owner;
          let r = repo;
          if (!o && typeof r === "string" && r.includes("/")) {
            const i = r.indexOf("/");
            o = r.slice(0, i);
            r = r.slice(i + 1);
          }
          return listGitHubReleases({ token: githubToken(), owner: o, repo: r, limit });
        },
      ),
    );
  }
  if (githubToken()) {
    tools.push(
      tool(
        "create_github_repo",
        "Create a new GitHub repository owned by the connected account. Use when the user asks for a new repo; then commit files with commit_to_github. Never invent a repo that does not exist without this tool.",
        { name: string(100), private: { type: "boolean" } },
        ["name"],
        (args, emit) =>
          gateWrite(
            {
              toolName: "create_github_repo",
              args,
              emit,
              target: `GitHub repository ${args.name} (${args.private ? "private" : "public"})`,
              changes: [`Create repository ${args.name} under the connected GitHub account`],
            },
            () =>
              createGitHubRepo({
                token: githubToken(),
                name: args.name,
                isPrivate: !!args.private,
              }),
          ),
      ),
      tool(
        "commit_to_github",
        "Commit existing conversation files to a GitHub repo. Each entry names a file already in this conversation (Files panel) by its exact name; set path to choose its location in the repo (defaults to name). Inline content is allowed for small new files. Omit repo to use the server default repo. Returns the branch and file URLs; only report them if returned.",
        {
          repo: { type: "string", maxLength: 200 },
          branch: string(120),
          message: string(200),
          files: filesSchema,
        },
        ["files"],
        (args, emit, available) => {
          const { repo, branch, message, files } = args;
          const target = parseRepo(repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          const resolved = resolveConnectorFiles(files, available);
          const text = (message || "Update files via Nexus").slice(0, 200);
          return gateWrite(
            {
              toolName: "commit_to_github",
              args,
              files: resolved,
              emit,
              target: `${target.owner}/${target.repo}@${branch || "(default branch)"}`,
              changes: [`Commit message: ${text}`, ...fileChangeLines(resolved)],
            },
            () =>
              commitFiles({
                token: githubToken(),
                ...target,
                branch,
                message: text,
                files: resolved,
              }),
          );
        },
      ),
      tool(
        "commit_zip_to_github",
        "Commit the CONTENTS of a ZIP archive unpacked into a GitHub repo, file by file, preserving binary files byte-for-byte. Source is either url (a public direct or sharing link - TransferNow, Google Drive, Dropbox, OneDrive; up to 50 MB, login/password links are refused) or name (a ZIP already in this conversation's Files panel, for example just fetched with fetch_file in the same message). Optional edits replace text entries by exact ZIP path before committing. Sensitive entries (.env, keys, credentials, tokens) are skipped and reported, and the approval card lists every file (max 100 files, 900 KB each). Requires approval like other writes. For individual authored text files use commit_to_github instead.",
        {
          repo: { type: "string", maxLength: 200 },
          branch: string(120),
          message: string(200),
          url: string(2048),
          name: string(180),
          edits: {
            type: "array",
            maxItems: 100,
            items: {
              type: "object",
              properties: {
                path: string(300),
                content: { type: "string", maxLength: 900000 },
              },
              required: ["path", "content"],
              additionalProperties: false,
            },
          },
        },
        [],
        async (args, emit, available) => {
          const target = parseRepo(args.repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          let buffer;
          if (args.url) {
            const file = await resolveSharedFile(args.url);
            buffer = file.buffer;
          } else if (args.name) {
            buffer = available?.get(args.name);
            if (!buffer)
              fail(
                `"${args.name}" is not a ZIP in this conversation. Fetch it first with fetch_file in the same message, or pass its public url instead.`,
              );
          } else
            fail("Provide url (public ZIP link) or name (ZIP in the Files panel).");
          const { files, skipped } = zipToCommitFiles(
            buffer,
            args.edits || [],
          );
          const text = (args.message || "Update files via Nexus").slice(0, 200);
          return gateWrite(
            {
              toolName: "commit_zip_to_github",
              args,
              files,
              emit,
              target: `${target.owner}/${target.repo}@${args.branch || "(default branch)"}`,
              changes: [
                `Commit message: ${text}`,
                ...fileChangeLines(files),
                ...(skipped.length
                  ? [
                      `Skipped (sensitive, not committed): ${skipped.join(", ")}`,
                    ]
                  : []),
              ],
            },
            () =>
              commitFiles({
                token: githubToken(),
                ...target,
                branch: args.branch,
                message: text,
                files,
              }),
          );
        },
      ),
      tool(
        "list_github_issues",
        "List open (or closed/all) issues and pull requests on a GitHub repo, newest first. Omit repo to use the server default repo. Use to triage bugs or check repo state; only report issue numbers/titles the tool returns.",
        {
          repo: { type: "string", maxLength: 200 },
          state: { type: "string", enum: ["open", "closed", "all"] },
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
        [],
        ({ repo, state = "open", limit = 20 }) => {
          const target = parseRepo(repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return listGitHubIssues({ token: githubToken(), ...target, state, limit });
        },
      ),
      tool(
        "get_github_repo",
        "Get details of a GitHub repository: description, default branch, stars, forks, open issues, language and visibility. Omit repo to use the server default repo.",
        { repo: { type: "string", maxLength: 200 } },
        [],
        ({ repo }) => {
          const target = parseRepo(repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return getGitHubRepo({ token: githubToken(), ...target });
        },
      ),
      tool(
        "list_github_branches",
        "List the branches of a GitHub repo with their protected flags. Use before committing or opening pull requests to confirm exact branch names.",
        { repo: { type: "string", maxLength: 200 } },
        [],
        ({ repo }) => {
          const target = parseRepo(repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return listGitHubBranches({ token: githubToken(), ...target });
        },
      ),
      tool(
        "get_github_file",
        "Read a text file from a GitHub repo (decoded; directories return their entries instead). Optionally pin a branch or ref. Use to inspect code before editing it or answering questions about the repo.",
        {
          repo: { type: "string", maxLength: 200 },
          path: string(500),
          ref: string(120),
        },
        ["path"],
        ({ repo, path, ref }) => {
          const target = parseRepo(repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return getGitHubFile({ token: githubToken(), ...target, path, ref });
        },
      ),
      tool(
        "list_github_commits",
        "List recent commits on a GitHub repo (optionally on one branch): short sha, first line of the message, author and date.",
        {
          repo: { type: "string", maxLength: 200 },
          branch: string(120),
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
        [],
        ({ repo, branch, limit = 20 }) => {
          const target = parseRepo(repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return listGitHubCommits({ token: githubToken(), ...target, branch, limit });
        },
      ),
      tool(
        "search_github_repositories",
        "Search GitHub repositories by keywords. GitHub search syntax works (for example 'user:octo', 'language:rust', 'stars:>100'). Returns name, description, stars, language and URL.",
        {
          query: string(256),
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
        ["query"],
        ({ query, limit = 20 }) =>
          searchGitHubRepositories({ token: githubToken(), query, limit }),
      ),
      tool(
        "list_github_pull_requests",
        "List pull requests on a GitHub repo (open by default): number, title, author, and head/base branches.",
        {
          repo: { type: "string", maxLength: 200 },
          state: { type: "string", enum: ["open", "closed", "all"] },
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
        [],
        ({ repo, state = "open", limit = 20 }) => {
          const target = parseRepo(repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return listGitHubPullRequests({ token: githubToken(), ...target, state, limit });
        },
      ),
      tool(
        "create_github_issue",
        "Create an issue on a GitHub repo with a title, optional body and labels. A confirmation card is shown and the issue is created only after approval.",
        {
          repo: { type: "string", maxLength: 200 },
          title: string(500),
          body: { type: "string", maxLength: 20000 },
          labels: { type: "array", items: { type: "string" }, maxItems: 20 },
        },
        ["title"],
        (args, emit) => {
          const target = parseRepo(args.repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return gateWrite(
            {
              toolName: "create_github_issue",
              args,
              emit,
              target: `Issue on ${target.owner}/${target.repo}`,
              changes: [
                `Create issue: ${String(args.title || "").slice(0, 200)}`,
                ...(args.body ? [`Body (${String(args.body).length} chars)`] : []),
                ...(Array.isArray(args.labels) && args.labels.length
                  ? [`Labels: ${args.labels.join(", ").slice(0, 200)}`]
                  : []),
              ],
            },
            () =>
              createGitHubIssue({
                token: githubToken(),
                ...target,
                title: args.title,
                body: args.body,
                labels: args.labels,
              }),
          );
        },
      ),
      tool(
        "fork_github_repo",
        "Fork a GitHub repository into the connected account (or into an organization when given). A confirmation card is shown and the fork is created only after approval.",
        {
          repo: { type: "string", maxLength: 200 },
          organization: string(100),
        },
        ["repo"],
        (args, emit) => {
          const target = parseRepo(args.repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return gateWrite(
            {
              toolName: "fork_github_repo",
              args,
              emit,
              target: `Fork of ${target.owner}/${target.repo}`,
              changes: [
                args.organization
                  ? `Fork into organization ${args.organization}`
                  : "Fork into the connected GitHub account",
              ],
            },
            () =>
              forkGitHubRepo({
                token: githubToken(),
                ...target,
                organization: args.organization,
              }),
          );
        },
      ),
    );
  }
  if (vercelToken()) {
    tools.push(
      tool(
        "list_vercel_projects",
        "List Vercel projects visible to the server token (read-only).",
        { teamId: string(120), limit: { type: "number" } },
        [],
        async ({ teamId, limit }) =>
          listVercelProjects({ token: vercelToken(), teamId, limit }),
      ),
      tool(
        "list_vercel_deployments",
        "List recent Vercel deployments, optionally for one project id (read-only).",
        {
          projectId: string(120),
          teamId: string(120),
          limit: { type: "number" },
        },
        [],
        async ({ projectId, teamId, limit }) =>
          listVercelDeployments({
            token: vercelToken(),
            teamId,
            projectId,
            limit,
          }),
      ),
      tool(
        "get_vercel_deployment",
        "Get status, url and target of one Vercel deployment by id or URL (read-only).",
        { id: string(300), teamId: string(120) },
        ["id"],
        async ({ id, teamId }) =>
          getVercelDeployment({ token: vercelToken(), teamId, id }),
      ),
    );
  }
  if (vercelToken()) {
    tools.push(
      tool(
        "deploy_to_vercel",
        "Deploy existing conversation files to Vercel as a production website. Files are named as in the Files panel/create_file calls; an index.html at the root is required. Returns the live deployment URL; only report a URL the tool returned.",
        {
          name: string(100),
          files: filesSchema,
        },
        ["files"],
        (args, emit, available) => {
          const resolved = resolveConnectorFiles(args.files, available);
          if (!resolved.some((f) => /(^|\/)index\.html?$/i.test(f.path)))
            fail("Deploying needs an index.html at the site root. Create it first with create_file (name: index.html), then deploy.");
          const projectName = sanitizeVercelName(args.name);
          return gateWrite(
            {
              toolName: "deploy_to_vercel",
              args,
              files: resolved,
              emit,
              target: `Vercel production deployment for project ${projectName}`,
              changes: [`Project name: ${projectName}`, ...fileChangeLines(resolved)],
            },
            () =>
              deployFiles({
                token: vercelToken(),
                teamId: vercelTeamId(),
                name: args.name,
                files: resolved,
              }),
          );
        },
      ),
    );
  }
  if (netlifyToken()) {
    tools.push(
      tool(
        "list_netlify_sites",
        "List Netlify sites visible to the server token (read-only).",
        { limit: { type: "number" } },
        [],
        async ({ limit }) =>
          listNetlifySites({ token: netlifyToken(), limit }),
      ),
      tool(
        "list_netlify_deploys",
        "List recent Netlify deploys for a site (siteId or NETLIFY_SITE_ID) (read-only).",
        { siteId: string(120), limit: { type: "number" } },
        [],
        async ({ siteId, limit }) =>
          listNetlifyDeploys({
            token: netlifyToken(),
            siteId: siteId || netlifySiteId(),
            limit,
          }),
      ),
    );
  }
  if (netlifyToken()) {
    tools.push(
      tool(
        "deploy_to_netlify",
        "Deploy existing conversation files to a Netlify site as a ZIP deploy. An index.html at the root is required. Omit siteId to use the server default site (NETLIFY_SITE_ID). Returns the live site URL; only report a URL the tool returned.",
        {
          siteId: string(100),
          files: filesSchema,
        },
        ["files"],
        (args, emit, available) => {
          const resolved = resolveConnectorFiles(args.files, available);
          if (!resolved.some((f) => /(^|\/)index\.html?$/i.test(f.path)))
            fail("Deploying needs an index.html at the site root. Create it first with create_file (name: index.html), then deploy.");
          const siteId = args.siteId || netlifySiteId();
          return gateWrite(
            {
              toolName: "deploy_to_netlify",
              args,
              files: resolved,
              emit,
              target: `Netlify site ${siteId || "(no site id set)"}`,
              changes: [`Site id: ${siteId || "(none — set NETLIFY_SITE_ID or pass siteId)"}`, ...fileChangeLines(resolved)],
            },
            () =>
              deployFilesToNetlify({
                token: netlifyToken(),
                siteId,
                files: resolved,
              }),
          );
        },
      ),
    );
  }
  if (gitlabToken()) {
    tools.push(
      tool(
        "get_gitlab_project",
        "Get one GitLab project by path (group/repo) or numeric id (read-only).",
        { project: string(300) },
        ["project"],
        async ({ project }) =>
          getGitLabProject({
            token: gitlabToken(),
            base: gitlabBaseUrl(),
            project,
          }),
      ),
      tool(
        "list_gitlab_issues",
        "List issues in a GitLab project by path (group/repo) or numeric id (read-only).",
        {
          project: string(300),
          state: string(30),
          limit: { type: "number" },
        },
        ["project"],
        async ({ project, state, limit }) =>
          listGitLabIssues({
            token: gitlabToken(),
            base: gitlabBaseUrl(),
            project,
            state,
            limit,
          }),
      ),
    );
  }
  if (gitlabToken()) {
    tools.push(
      tool(
        "list_gitlab_projects",
        "List GitLab projects the token can access, optionally filtered by a search term. Use to find the right project path before committing.",
        {
          search: string(200),
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
        [],
        ({ search = "", limit = 20 }) =>
          listGitLabProjects({ token: gitlabToken(), search, limit }),
      ),
      tool(
        "create_gitlab_project",
        "Create a new GitLab project owned by the connected account. Use when the user asks for a new GitLab project; commit files with commit_to_gitlab afterwards.",
        { name: string(100), private: { type: "boolean" } },
        ["name"],
        (args, emit) =>
          gateWrite(
            {
              toolName: "create_gitlab_project",
              args,
              emit,
              target: `GitLab project ${args.name} (${args.private === false ? "public" : "private"})`,
              changes: [`Create project ${args.name} under the connected GitLab account`],
            },
            () =>
              createGitLabProject({
                token: gitlabToken(),
                name: args.name,
                isPrivate: args.private !== false,
              }),
          ),
      ),
      tool(
        "commit_to_gitlab",
        "Commit existing conversation files to a GitLab project. project is a path like group/subgroup/repo (or numeric id) from list_gitlab_projects. Each file entry names a file already in this conversation by its exact name; set path for its location in the repo. Returns the branch; only report what the tool returns.",
        {
          project: string(300),
          branch: string(120),
          message: string(200),
          files: filesSchema,
        },
        ["project", "files"],
        (args, emit, available) => {
          const resolved = resolveConnectorFiles(args.files, available);
          const text = (args.message || "Update files via Nexus").slice(0, 200);
          return gateWrite(
            {
              toolName: "commit_to_gitlab",
              args,
              files: resolved,
              emit,
              target: `${args.project}@${args.branch || "(default branch)"}`,
              changes: [`Commit message: ${text}`, ...fileChangeLines(resolved)],
            },
            () =>
              commitFilesToGitLab({
                token: gitlabToken(),
                project: args.project,
                branch: args.branch,
                message: text,
                files: resolved,
              }),
          );
        },
      ),
    );
  }
  if (supabaseUrl() && supabaseServiceKey()) {
    tools.push(
      tool(
        "supabase_list_tables",
        "List tables/views exposed by the Supabase PostgREST API (read-only).",
        {},
        [],
        async () =>
          listSupabaseTables({
            url: supabaseUrl(),
            key: supabaseServiceKey(),
          }),
      ),
      tool(
        "supabase_list_storage_buckets",
        "List Supabase storage buckets (read-only).",
        {},
        [],
        async () =>
          listSupabaseStorageBuckets({
            url: supabaseUrl(),
            key: supabaseServiceKey(),
          }),
      ),
    );
  }
  if (supabaseUrl() && supabaseServiceKey()) {
    tools.push(
      tool(
        "supabase_query",
        "Query rows from a Supabase (Postgres) table via PostgREST with the server-configured project. Read-only select with one optional filter, ordering and pagination. Table/column names must be plain identifiers. Returns the rows it read.",
        {
          table: string(100),
          select: string(500),
          filterColumn: string(100),
          filterOperator: { type: "string", enum: ["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike"] },
          filterValue: string(500),
          orderBy: string(100),
          orderDirection: { type: "string", enum: ["asc", "desc"] },
          limit: { type: "integer", minimum: 1, maximum: 100 },
          offset: { type: "integer", minimum: 0, maximum: 10000 },
        },
        ["table"],
        (args) =>
          querySupabaseTable({
            url: supabaseUrl(),
            key: supabaseServiceKey(),
            table: args.table,
            select: args.select,
            filterColumn: args.filterColumn,
            filterOperator: args.filterOperator,
            filterValue: args.filterValue,
            orderBy: args.orderBy,
            orderDirection: args.orderDirection,
            limit: args.limit ?? 50,
            offset: args.offset ?? 0,
          }),
      ),
      tool(
        "supabase_insert",
        "Insert 1–20 rows (JSON objects of column values) into a Supabase table using the server-configured project. Use for seed/test data the user asked for; confirm the table and values from the conversation first. Returns the inserted rows as stored.",
        {
          table: string(100),
          rows: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: { type: "object", additionalProperties: true },
          },
        },
        ["table", "rows"],
        (args, emit) => {
          const tableName = sbIdentifier(args.table, "table");
          return gateWrite(
            {
              toolName: "supabase_insert",
              args,
              emit,
              target: `Supabase table ${tableName}`,
              changes: [
                `Insert ${Array.isArray(args.rows) ? args.rows.length : 0} row(s):`,
                ...(Array.isArray(args.rows)
                  ? args.rows.map((r) => clip(JSON.stringify(r), 300))
                  : []),
              ],
            },
            () =>
              insertSupabaseRows({
                url: supabaseUrl(),
                key: supabaseServiceKey(),
                table: args.table,
                rows: args.rows,
              }),
          );
        },
      ),
    );
  }
  if (neonConnectionString()) {
    tools.push(
      tool(
        "neon_list_tables",
        "List tables in the Neon database (read-only).",
        {},
        [],
        async () =>
          listNeonTables({
            connectionString: neonConnectionString(),
          }),
      ),
    );
  }
  if (neonConnectionString()) {
    tools.push(
      tool(
        "neon_sql",
        "Run ONE SQL statement against the server-configured Neon Postgres database (SELECT, INSERT, UPDATE, DELETE…). No semicolons inside the query; use $1, $2… placeholders and pass values in params. Returns rows/fields/rowCount. Only run writes the user asked for.",
        {
          query: string(4000),
          params: {
            type: "array",
            maxItems: 20,
            items: {
              anyOf: [
                { type: "string" },
                { type: "number" },
                { type: "boolean" },
                { type: "null" },
              ],
            },
          },
        },
        ["query"],
        (args, emit) => {
          const execute = () =>
            neonSql({
              connectionString: neonConnectionString(),
              query: args.query,
              params: args.params || [],
            });
          if (classifyNeonSql(args.query) === "read") return execute();
          return gateWrite(
            {
              toolName: "neon_sql",
              args,
              emit,
              target: "Neon Postgres database (server-configured)",
              changes: [
                `SQL: ${clip(args.query, 1000)}`,
                ...(args.params?.length
                  ? [`Params: ${clip(JSON.stringify(args.params), 300)}`]
                  : []),
              ],
            },
            execute,
          );
        },
      ),
    );
  }
  if (cloudflareToken()) {
    tools.push(
      tool(
        "cloudflare_list_zones",
        "List Cloudflare zones (domains) visible to the server token (read-only).",
        { limit: { type: "number" } },
        [],
        async ({ limit }) =>
          listCloudflareZones({ token: cloudflareToken(), limit }),
      ),
    );
  }
  if (cloudflareToken()) {
    tools.push(
      tool(
        "cloudflare_list_dns",
        "List DNS records in a Cloudflare zone (omit zoneId to use the server default zone), optionally filtered by type or exact name. Use before creating/changing records and to answer 'where does this domain point?'.",
        {
          zoneId: string(64),
          type: { type: "string", enum: ["A", "AAAA", "CNAME", "TXT", "MX", "NS", "SRV", "CAA"] },
          name: string(255),
          limit: { type: "integer", minimum: 1, maximum: 100 },
        },
        [],
        ({ zoneId, type, name, limit = 50 }) =>
          listCloudflareDns({ token: cloudflareToken(), zoneId: zoneId || cloudflareZoneId(), type, name, limit }),
      ),
      tool(
        "cloudflare_upsert_dns",
        "Create a DNS record in a Cloudflare zone, or update it if the same name+type already exists (omit zoneId for the server default zone). TTL 1 means automatic. Only change records the user asked for; report the saved record the tool returns.",
        {
          zoneId: string(64),
          name: string(255),
          type: { type: "string", enum: ["A", "AAAA", "CNAME", "TXT", "MX", "NS", "SRV", "CAA"] },
          content: string(1000),
          ttl: { type: "integer", minimum: 60, maximum: 86400 },
        },
        ["name", "type", "content"],
        async (args, emit) => {
          const zoneId = args.zoneId || cloudflareZoneId();
          const ttl = args.ttl ?? 1;
          let currentLine =
            "Current record could not be read before confirmation; the change will create or update as needed.";
          try {
            const listed = await listCloudflareDns({
              token: cloudflareToken(),
              zoneId,
              type: args.type,
              name: args.name,
              limit: 1,
            });
            const cur = listed.records?.[0];
            currentLine = cur
              ? `Current: ${cur.type} ${cur.name} -> ${cur.content} (TTL ${cur.ttl === 1 ? "automatic" : cur.ttl}) — will update it.`
              : "No existing record with this name and type (will create).";
          } catch {
            // Validation errors surface again on execution after approval.
          }
          return gateWrite(
            {
              toolName: "cloudflare_upsert_dns",
              args,
              emit,
              target: `Cloudflare DNS ${args.type} ${args.name}`,
              changes: [
                `Zone: ${zoneId}`,
                `${args.type} ${args.name} -> ${args.content} (TTL ${ttl === 1 ? "automatic" : ttl})`,
                currentLine,
              ],
            },
            () =>
              upsertCloudflareDns({
                token: cloudflareToken(),
                zoneId,
                name: args.name,
                type: args.type,
                content: args.content,
                ttl,
              }),
          );
        },
      ),
    );
  }
  if (sentryToken() && sentryOrg()) {
    tools.push(
      tool(
        "sentry_get_issue",
        "Get one Sentry issue by id or short id, e.g. NEXUS-123 (read-only).",
        { issueId: string(120) },
        ["issueId"],
        async ({ issueId }) =>
          getSentryIssue({
            token: sentryToken(),
            org: sentryOrg(),
            issueId,
          }),
      ),
    );
  }
  if (sentryToken() && sentryOrg()) {
    tools.push(
      tool(
        "sentry_list_issues",
        "List Sentry issues in the configured organization (default: unresolved). Use when the user asks about production errors or what is breaking. Returns id, title, count and permalink for each issue.",
        {
          query: string(200),
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
        [],
        ({ query = "is:unresolved", limit = 20 }) =>
          listSentryIssues({ token: sentryToken(), org: sentryOrg(), query, limit }),
      ),
      tool(
        "sentry_resolve_issue",
        "Resolve one Sentry issue by the id or short id returned by sentry_list_issues. Only resolve issues the user asked to resolve.",
        { issueId: string(80) },
        ["issueId"],
        (args, emit) =>
          gateWrite(
            {
              toolName: "sentry_resolve_issue",
              args,
              emit,
              target: `Sentry issue ${args.issueId} in org ${sentryOrg()}`,
              changes: [`Mark issue ${args.issueId} as resolved`],
            },
            () =>
              resolveSentryIssue({
                token: sentryToken(),
                org: sentryOrg(),
                issueId: args.issueId,
              }),
          ),
      ),
    );
  }
  if (renderToken()) {
    tools.push(
      tool(
        "list_render_services",
        "List Render services visible to the server token (read-only).",
        { limit: { type: "number" } },
        [],
        async ({ limit }) =>
          listRenderServices({ token: renderToken(), limit }),
      ),
      tool(
        "list_render_deploys",
        "List recent Render deploys for a service (serviceId or RENDER_SERVICE_ID) (read-only).",
        { serviceId: string(120), limit: { type: "number" } },
        [],
        async ({ serviceId, limit }) =>
          listRenderDeploys({
            token: renderToken(),
            serviceId: serviceId || renderServiceId(),
            limit,
          }),
      ),
    );
  }
  if (renderToken()) {
    tools.push(
      tool(
        "deploy_to_render",
        "Trigger a deploy of an existing Render service (code already connected to Render, e.g. pushed to its GitHub repo) and wait until it is live. Omit serviceId to use the server default service (RENDER_SERVICE_ID). Returns the deploy id/status the tool observed.",
        {
          serviceId: string(100),
          clearCache: { type: "boolean" },
        },
        [],
        (args, emit) => {
          const serviceId = args.serviceId || renderServiceId();
          return gateWrite(
            {
              toolName: "deploy_to_render",
              args,
              emit,
              target: `Render service ${serviceId || "(no service id set)"}`,
              changes: [
                `Trigger a deploy of service ${serviceId || "(none — set RENDER_SERVICE_ID or pass serviceId)"}`,
                args.clearCache ? "Build cache: clear" : "Build cache: keep",
              ],
            },
            () =>
              deployToRender({
                token: renderToken(),
                serviceId,
                clearCache: !!args.clearCache,
              }),
          );
        },
      ),
    );
  }
  if (huggingFaceToken()) {
    tools.push(
      tool(
        "hf_get_repo_info",
        "Get info about one Hugging Face repo (model, dataset or space) (read-only).",
        { id: string(200), kind: string(30) },
        ["id"],
        async ({ id, kind }) =>
          hfGetRepoInfo({
            token: huggingFaceToken(),
            id,
            kind: kind || "model",
          }),
      ),
    );
  }
  if (huggingFaceToken()) {
    tools.push(
      tool(
        "hf_search",
        "Search Hugging Face models, datasets or Spaces by keyword. Use when the user needs a model/dataset for ML code. Returns ids, downloads and likes; only cite ids the tool returned.",
        {
          kind: { type: "string", enum: ["model", "dataset", "space"] },
          query: string(200),
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
        [],
        ({ kind = "model", query = "", limit = 20 }) =>
          hfSearch({ token: huggingFaceToken(), kind, query, limit }),
      ),
      tool(
        "hf_create_repo",
        "Create a Hugging Face repo (model, dataset or Space) under the connected account. name is bare (my-thing) or owner/name. Uploading files is not included — create first, then tell the user how to push files.",
        {
          name: string(200),
          type: { type: "string", enum: ["model", "dataset", "space"] },
          private: { type: "boolean" },
        },
        ["name"],
        (args, emit) =>
          gateWrite(
            {
              toolName: "hf_create_repo",
              args,
              emit,
              target: `Hugging Face ${args.type || "model"} repo ${args.name}`,
              changes: [
                `Create ${args.private ? "private" : "public"} ${args.type || "model"} repo ${args.name} under the connected account`,
              ],
            },
            () =>
              createHuggingFaceRepo({
                token: huggingFaceToken(),
                name: args.name,
                type: args.type || "model",
                isPrivate: !!args.private,
              }),
          ),
      ),
    );
  }
  return tools;
}


// The Top 10 coding connectors, in rank order. `env` names ALL required
// variables; `missing` lists the ones actually unset. Status is one of:
//   connected       - a cheap read-only probe succeeded
//   not_configured  - the primary token is not set
//   missing_setting - token present, a required secondary setting absent
//   invalid_token   - the service rejected the credential (401/403)
//   unverified      - settings complete but the probe could not conclude
//                     (network/timeout/other HTTP) — never shown as a bad
//                     token. No secret value is ever included.
const CONNECTOR_DEFS = [
  { id: "github", name: "GitHub", blurb: "Code hosting — create repos, commit files, list issues", env: "GITHUB_TOKEN", tokenUrl: "https://github.com/settings/tokens" },
  { id: "vercel", name: "Vercel", blurb: "Deploy frontends and websites to production", env: "VERCEL_TOKEN", tokenUrl: "https://vercel.com/account/tokens" },
  { id: "netlify", name: "Netlify", blurb: "Deploy static/JAMstack sites, alternative to Vercel", env: "NETLIFY_AUTH_TOKEN + NETLIFY_SITE_ID", tokenUrl: "https://app.netlify.com/user/applications" },
  { id: "gitlab", name: "GitLab", blurb: "Second Git host — projects, commits and CI repos", env: "GITLAB_TOKEN", tokenUrl: "https://gitlab.com/-/user_settings/personal_access_tokens" },
  { id: "supabase", name: "Supabase", blurb: "Postgres backend — query and insert table rows", env: "SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY", tokenUrl: "https://supabase.com/dashboard" },
  { id: "neon", name: "Neon", blurb: "Serverless Postgres — run SQL statements", env: "NEON_CONNECTION_STRING", tokenUrl: "https://console.neon.tech/app/settings/api-keys" },
  { id: "cloudflare", name: "Cloudflare", blurb: "DNS — list and update records for custom domains", env: "CLOUDFLARE_API_TOKEN + CLOUDFLARE_ZONE_ID", tokenUrl: "https://dash.cloudflare.com/profile/api-tokens" },
  { id: "sentry", name: "Sentry", blurb: "Error monitoring — list and resolve production issues", env: "SENTRY_AUTH_TOKEN + SENTRY_ORG", tokenUrl: "https://sentry.io/settings/account/api/auth-tokens/" },
  { id: "render", name: "Render", blurb: "Deploy backends/APIs — trigger service deploys", env: "RENDER_API_TOKEN + RENDER_SERVICE_ID", tokenUrl: "https://dashboard.render.com/u/settings" },
  { id: "huggingface", name: "Hugging Face", blurb: "ML models, datasets and Spaces — search and create repos", env: "HUGGINGFACE_TOKEN", tokenUrl: "https://huggingface.co/settings/tokens" },
];

function connectorMissing(id) {
  const done = { status: null, missing: [] };
  const partial = (primarySet, missing) =>
    primarySet ? { status: "missing_setting", missing } : { status: "not_configured", missing };
  switch (id) {
    case "github":
      return githubToken() ? done : partial(false, ["GITHUB_TOKEN"]);
    case "vercel":
      return vercelToken() ? done : partial(false, ["VERCEL_TOKEN"]);
    case "netlify": {
      const missing = [
        ...(netlifyToken() ? [] : ["NETLIFY_AUTH_TOKEN"]),
        ...(netlifySiteId() ? [] : ["NETLIFY_SITE_ID"]),
      ];
      return missing.length ? partial(!!netlifyToken(), missing) : done;
    }
    case "gitlab":
      return gitlabToken() ? done : partial(false, ["GITLAB_TOKEN"]);
    case "supabase": {
      const missing = [
        ...(supabaseUrl() ? [] : ["SUPABASE_URL"]),
        ...(supabaseServiceKey() ? [] : ["SUPABASE_SERVICE_ROLE_KEY"]),
      ];
      return missing.length
        ? { status: missing.length === 2 ? "not_configured" : "missing_setting", missing }
        : done;
    }
    case "neon":
      return neonConnectionString() ? done : partial(false, ["NEON_CONNECTION_STRING"]);
    case "cloudflare": {
      const missing = [
        ...(cloudflareToken() ? [] : ["CLOUDFLARE_API_TOKEN"]),
        ...(cloudflareZoneId() ? [] : ["CLOUDFLARE_ZONE_ID"]),
      ];
      return missing.length ? partial(!!cloudflareToken(), missing) : done;
    }
    case "sentry": {
      const missing = [
        ...(sentryToken() ? [] : ["SENTRY_AUTH_TOKEN"]),
        ...(sentryOrg() ? [] : ["SENTRY_ORG"]),
      ];
      return missing.length ? partial(!!sentryToken(), missing) : done;
    }
    case "render": {
      const missing = [
        ...(renderToken() ? [] : ["RENDER_API_TOKEN"]),
        ...(renderServiceId() ? [] : ["RENDER_SERVICE_ID"]),
      ];
      return missing.length ? partial(!!renderToken(), missing) : done;
    }
    case "huggingface":
      return huggingFaceToken() ? done : partial(false, ["HUGGINGFACE_TOKEN"]);
    default:
      return done;
  }
}

// Safe, non-secret hint shown next to a status (account/host/org names).
function connectorDetailHint(id) {
  switch (id) {
    case "github":
      return "token configured";
    case "vercel":
      return vercelTeamId() ? "team configured" : "personal account";
    case "netlify":
      return "site configured";
    case "gitlab":
      try {
        return new URL(gitlabBaseUrl()).hostname;
      } catch {
        return "GitLab instance";
      }
    case "supabase":
      try {
        return supabaseUrl() ? new URL(supabaseUrl()).hostname : "project configured";
      } catch {
        return "project configured";
      }
    case "neon":
      return "connection string configured";
    case "cloudflare":
      return "zone configured";
    case "sentry":
      return sentryOrg() ? `org ${sentryOrg()}` : "org configured";
    case "render":
      return "service configured";
    case "huggingface":
      return "token configured";
    default:
      return null;
  }
}

// Synchronous catalog (settings presence only); used as the status
// endpoint's fallback. connectorsStatus() upgrades complete entries
// with real probe results.
export function connectorCatalog() {
  return CONNECTOR_DEFS.map((def) => {
    const missing = connectorMissing(def.id);
    const complete = !missing.status;
    return {
      ...def,
      status: complete ? "unverified" : missing.status,
      configured: complete,
      missing: missing.missing,
      detail: complete ? connectorDetailHint(def.id) : null,
      ...(def.id === "github"
        ? { via: githubVia(), oauthConnect: githubOAuthConfigured() }
        : {}),
    };
  });
}

function githubVia() {
  return requestGithubToken() ? "oauth" : envGithubToken() ? "env" : null;
}

async function probeJson(url, headers) {
  try {
    const res = await fetch(url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  } catch {
    return null;
  }
}

async function probeStatus(url, options) {
  try {
    const res = await fetch(url, {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    await res.body?.cancel().catch(() => {});
    return res.status;
  } catch {
    return null;
  }
}

const classifyProbe = (code) =>
  code === 401 || code === 403
    ? "invalid_token"
    : code >= 200 && code < 300
      ? "connected"
      : "unverified";

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

async function runProbe(id) {
  const unverified = { status: "unverified", detail: connectorDetailHint(id) };
  const invalid = { status: "invalid_token", detail: "rejected by the service" };
  switch (id) {
    case "github": {
      const r = await probeJson("https://api.github.com/user", ghHeaders(githubToken()));
      if (!r) return unverified;
      if (classifyProbe(r.status) !== "connected") return classifyProbe(r.status) === "invalid_token" ? invalid : unverified;
      const login = r.body?.login || null;
      return { status: "connected", detail: login ? `@${login}` : "token configured" };
    }
    case "vercel": {
      const r = await probeJson("https://api.vercel.com/v2/user", bearer(vercelToken()));
      if (!r) return unverified;
      if (classifyProbe(r.status) !== "connected") return classifyProbe(r.status) === "invalid_token" ? invalid : unverified;
      const user = r.body?.user || r.body || {};
      return { status: "connected", detail: user.username || user.name || connectorDetailHint(id) };
    }
    case "netlify": {
      const r = await probeJson("https://api.netlify.com/api/v1/user", bearer(netlifyToken()));
      if (!r) return unverified;
      if (classifyProbe(r.status) !== "connected") return classifyProbe(r.status) === "invalid_token" ? invalid : unverified;
      return { status: "connected", detail: r.body?.full_name || r.body?.email || connectorDetailHint(id) };
    }
    case "gitlab": {
      const r = await probeJson(`${gitlabBaseUrl()}/api/v4/user`, bearer(gitlabToken()));
      if (!r) return unverified;
      if (classifyProbe(r.status) !== "connected") return classifyProbe(r.status) === "invalid_token" ? invalid : unverified;
      return { status: "connected", detail: r.body?.username ? `@${r.body.username}` : connectorDetailHint(id) };
    }
    case "supabase": {
      let origin;
      try {
        origin = supabaseOrigin(supabaseUrl());
      } catch {
        return { status: "missing_setting", detail: "SUPABASE_URL is not a valid https URL" };
      }
      const code = await probeStatus(`${origin}/rest/v1/`, {
        headers: sbHeaders(supabaseServiceKey(), { Accept: "application/json" }),
      });
      if (code === null) return unverified;
      return classifyProbe(code) === "connected"
        ? { status: "connected", detail: connectorDetailHint(id) }
        : classifyProbe(code) === "invalid_token"
          ? invalid
          : unverified;
    }
    case "neon": {
      const cs = neonConnectionString();
      let host;
      try {
        host = neonEndpointHost(cs);
      } catch {
        return { status: "invalid_token", detail: "connection string is not a valid URL" };
      }
      const code = await probeStatus(`https://${host}/sql`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Neon-Connection-String": cs },
        body: JSON.stringify({ query: "SELECT 1", params: [] }),
      });
      if (code === null) return unverified;
      return classifyProbe(code) === "connected"
        ? { status: "connected", detail: "connection verified" }
        : classifyProbe(code) === "invalid_token"
          ? invalid
          : unverified;
    }
    case "cloudflare": {
      const r = await probeJson(
        "https://api.cloudflare.com/client/v4/user/tokens/verify",
        bearer(cloudflareToken()),
      );
      if (!r) return unverified;
      if (r.body?.success === false || classifyProbe(r.status) === "invalid_token") return invalid;
      return r.body?.result?.status === "active" || classifyProbe(r.status) === "connected"
        ? { status: "connected", detail: "token verified" }
        : unverified;
    }
    case "sentry": {
      const r = await probeJson("https://sentry.io/api/0/organizations/", bearer(sentryToken()));
      if (!r) return unverified;
      if (classifyProbe(r.status) !== "connected") return classifyProbe(r.status) === "invalid_token" ? invalid : unverified;
      const orgs = Array.isArray(r.body) ? r.body : [];
      return orgs.some((o) => o.slug === sentryOrg())
        ? { status: "connected", detail: `org ${sentryOrg()}` }
        : { status: "missing_setting", detail: `org "${sentryOrg()}" not found for this token` };
    }
    case "render": {
      const code = await probeStatus("https://api.render.com/v1/services?limit=1", {
        headers: bearer(renderToken()),
      });
      if (code === null) return unverified;
      return classifyProbe(code) === "connected"
        ? { status: "connected", detail: "token verified" }
        : classifyProbe(code) === "invalid_token"
          ? invalid
          : unverified;
    }
    case "huggingface": {
      const r = await probeJson("https://huggingface.co/api/whoami-v2", bearer(huggingFaceToken()));
      if (!r) return unverified;
      if (classifyProbe(r.status) !== "connected") return classifyProbe(r.status) === "invalid_token" ? invalid : unverified;
      const who = r.body?.user || r.body?.name || r.body?.fullname || null;
      return { status: "connected", detail: who ? `@${who}` : "token configured" };
    }
    default:
      return unverified;
  }
}

const credentialFingerprint = (id) => {
  switch (id) {
    case "github": return githubToken();
    case "vercel": return vercelToken();
    case "netlify": return netlifyToken() + "|" + netlifySiteId();
    case "gitlab": return gitlabToken() + "|" + gitlabBaseUrl();
    case "supabase": return supabaseUrl() + "|" + supabaseServiceKey();
    case "neon": return neonConnectionString();
    case "cloudflare": return cloudflareToken() + "|" + cloudflareZoneId();
    case "sentry": return sentryToken() + "|" + sentryOrg();
    case "render": return renderToken() + "|" + renderServiceId();
    case "huggingface": return huggingFaceToken();
    default: return "";
  }
};

const probeCache = new Map();
async function probeConnector(id) {
  const key = id + ":" + sha256(credentialFingerprint(id)).slice(0, 10);
  const hit = probeCache.get(key);
  if (hit && hit.at + 60000 > Date.now()) return hit.value;
  const value = await runProbe(id);
  probeCache.set(key, { at: Date.now(), value });
  return value;
}

// Status for the Connectors panel: missing settings short-circuit, and
// complete settings are upgraded with a cached (60s) read-only probe.
// Never exposes tokens. Legacy `github`/`vercel` fields stay for older
// panel code (`configured` there keeps its env-presence meaning).
export async function connectorsStatus() {
  const repo = defaultGithubRepo();
  const entries = await Promise.all(
    CONNECTOR_DEFS.map(async (def) => {
      const missing = connectorMissing(def.id);
      const ghExtra =
        def.id === "github"
          ? { via: githubVia(), oauthConnect: githubOAuthConfigured() }
          : {};
      if (missing.status)
        return { ...def, ...ghExtra, status: missing.status, configured: false, missing: missing.missing, detail: null };
      const probed = await probeConnector(def.id);
      return {
        ...def,
        ...ghExtra,
        status: probed.status,
        configured: probed.status === "connected",
        missing: [],
        detail: probed.detail,
      };
    }),
  );
  const ghEntry = entries.find((e) => e.id === "github");
  return {
    connectors: entries,
    github: {
      configured: !!githubToken(),
      // Derived from this request's own probe detail (never a shared
      // cache): with per-user tokens, another visitor's login must
      // never surface here.
      login:
        ghEntry?.detail?.startsWith("@") ? ghEntry.detail.slice(1) : null,
      via: githubVia(),
      oauthConnect: githubOAuthConfigured(),
      defaultRepo: repo ? `${repo.owner}/${repo.repo}` : null,
    },
    vercel: {
      configured: !!vercelToken(),
      team: vercelTeamId() ? "team configured" : "personal account",
    },
  };
}
