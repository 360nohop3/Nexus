import { tool, string } from "./core.mjs";
import { fail } from "./web.mjs";
import Zip from "adm-zip";

// Top 10 coding connectors: GitHub, Vercel, Netlify, GitLab, Supabase,
// Neon, Cloudflare DNS, Sentry, Render and Hugging Face. Tokens are
// server-only env configuration, following the same pattern as FAL_KEY:
// a connector's tools simply do not exist for the model until the owner
// configures it, and no credential ever reaches the browser. With them
// set, Nexus can commit code, deploy sites and backends, query databases,
// manage DNS, triage errors and search ML models from chat — no
// ZIP download/upload round-trip.

export const githubToken = () =>
  (process.env.GITHUB_TOKEN || process.env.NEXUS_GITHUB_TOKEN || "").trim();
export const vercelToken = () => (process.env.VERCEL_TOKEN || "").trim();
export const vercelTeamId = () =>
  (process.env.VERCEL_TEAM_ID || "").trim() || null;
export const netlifyToken = () => (process.env.NETLIFY_AUTH_TOKEN || "").trim();
export const netlifySiteId = () => (process.env.NETLIFY_SITE_ID || "").trim();
export const gitlabToken = () => (process.env.GITLAB_TOKEN || "").trim();
export const gitlabBaseUrl = () =>
  (process.env.GITLAB_URL || "https://gitlab.com").trim().replace(/\/+$/, "");
export const supabaseUrl = () =>
  (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
export const supabaseServiceKey = () =>
  (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    ""
  ).trim();
export const neonConnectionString = () =>
  (process.env.NEON_CONNECTION_STRING || "").trim();
export const cloudflareToken = () =>
  (process.env.CLOUDFLARE_API_TOKEN || "").trim();
export const cloudflareZoneId = () =>
  (process.env.CLOUDFLARE_ZONE_ID || "").trim();
export const sentryToken = () => (process.env.SENTRY_AUTH_TOKEN || "").trim();
export const sentryOrg = () => (process.env.SENTRY_ORG || "").trim();
export const renderToken = () => (process.env.RENDER_API_TOKEN || "").trim();
export const renderServiceId = () =>
  (process.env.RENDER_SERVICE_ID || "").trim();
export const huggingFaceToken = () =>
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
  if (!res.ok)
    fail(
      `${options.label || "Service"} request failed (HTTP ${res.status}): ${
        body?.message ||
        body?.error?.message ||
        (Array.isArray(body?.errors) ? body.errors[0]?.message : null) ||
        "unknown error"
      }`,
    );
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
  const targetBranch = branch?.trim() || repoInfo.default_branch;
  if (!targetBranch) fail("Could not determine the repository default branch.");
  const refOf = async (name) => {
    try {
      const ref = await gh(token, `${base}/git/ref/heads/${name}`);
      return ref.object.sha;
    } catch {
      return null;
    }
  };
  if (!(await refOf(targetBranch))) {
    const fromSha = await refOf(repoInfo.default_branch);
    if (!fromSha) fail(`Branch ${targetBranch} not found and no default branch to create it from.`);
    await gh(token, `${base}/git/refs`, {
      method: "POST",
      body: JSON.stringify({ ref: `refs/heads/${targetBranch}`, sha: fromSha }),
    });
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
    const saved = await gh(token, `${base}/contents/${ghPath(f.path)}`, {
      method: "PUT",
      body: JSON.stringify({
        message,
        content: f.content.toString("base64"),
        branch: targetBranch,
        ...(sha ? { sha } : {}),
      }),
    });
    if (saved.content?.html_url) urls.push(saved.content.html_url);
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
// poll until the deployment is ready.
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
  const created = await apiJson(`https://api.vercel.com/v12/now/deployments${team}`, {
    label: "Vercel",
    method: "POST",
    headers,
    body: JSON.stringify({
      name: sanitizeVercelName(name),
      target: "production",
      files: files.map((f) => ({
        file: f.path,
        data: f.content.toString("base64"),
      })),
    }),
  });
  const url = created.url ? `https://${created.url}` : null;
  let state = created.readyState;
  const deadline = Date.now() + timeoutMs;
  while (state !== "READY") {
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
    if (current.errorMessage) created.errorMessage = current.errorMessage;
    if (current.url) created.url = `https://${current.url}`;
  }
  const finalUrl = created.url?.startsWith("http") ? created.url : url;
  return {
    deployed: `Deployed to Vercel: ${finalUrl || "deployment ready"}`,
    url: finalUrl,
    name: sanitizeVercelName(name),
    files: files.map((f) => f.path),
  };
}

// --- GitHub issues (read) -------------------------------------------------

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

const RENDER_FAILED = new Set(["build_failed", "update_failed", "canceled", "cancelled", "failed", "error", "deactivated"]);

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
  const deployId = created.id;
  let status = String(created.status || "").toLowerCase();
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
  Authorization: `Bearer ${key}`,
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
  let host;
  try {
    host = new URL(cs).hostname;
  } catch {
    fail("NEON_CONNECTION_STRING on the server is not a valid connection URL.");
  }
  const endpointHost = host.replace("-pooler.", ".");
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
  const data = await apiJson(
    `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/issues/${encodeURIComponent(id)}/`,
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
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ type, name: repoName, private: !!isPrivate }),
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

export function connectorTools() {
  const tools = [];
  if (githubToken()) {
    tools.push(
      tool(
        "create_github_repo",
        "Create a new GitHub repository owned by the connected account. Use when the user asks for a new repo; then commit files with commit_to_github. Never invent a repo that does not exist without this tool.",
        { name: string(100), private: { type: "boolean" } },
        ["name"],
        ({ name, private: isPrivate = false }) =>
          createGitHubRepo({ token: githubToken(), name, isPrivate }),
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
        ({ repo, branch, message, files }, _emit, available) => {
          const target = parseRepo(repo) || defaultGithubRepo();
          if (!target)
            fail("No GitHub repo specified. Ask the user for owner/repo (for example octo/my-site), then retry.");
          return commitFiles({
            token: githubToken(),
            ...target,
            branch,
            message: (message || "Update files via Nexus").slice(0, 200),
            files: resolveConnectorFiles(files, available),
          });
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
        ({ name, files }, _emit, available) => {
          const resolved = resolveConnectorFiles(files, available);
          if (!resolved.some((f) => /(^|\/)index\.html?$/i.test(f.path)))
            fail("Deploying needs an index.html at the site root. Create it first with create_file (name: index.html), then deploy.");
          return deployFiles({
            token: vercelToken(),
            teamId: vercelTeamId(),
            name,
            files: resolved,
          });
        },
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
        ({ siteId, files }, _emit, available) => {
          const resolved = resolveConnectorFiles(files, available);
          if (!resolved.some((f) => /(^|\/)index\.html?$/i.test(f.path)))
            fail("Deploying needs an index.html at the site root. Create it first with create_file (name: index.html), then deploy.");
          return deployFilesToNetlify({
            token: netlifyToken(),
            siteId: siteId || netlifySiteId(),
            files: resolved,
          });
        },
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
        ({ name, private: isPrivate = true }) =>
          createGitLabProject({ token: gitlabToken(), name, isPrivate }),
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
        ({ project, branch, message, files }, _emit, available) =>
          commitFilesToGitLab({
            token: gitlabToken(),
            project,
            branch,
            message: (message || "Update files via Nexus").slice(0, 200),
            files: resolveConnectorFiles(files, available),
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
        ({ table, rows }) =>
          insertSupabaseRows({ url: supabaseUrl(), key: supabaseServiceKey(), table, rows }),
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
        ({ query, params = [] }) =>
          neonSql({ connectionString: neonConnectionString(), query, params }),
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
        ({ zoneId, name, type, content, ttl = 1 }) =>
          upsertCloudflareDns({ token: cloudflareToken(), zoneId: zoneId || cloudflareZoneId(), name, type, content, ttl }),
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
        ({ issueId }) => resolveSentryIssue({ token: sentryToken(), org: sentryOrg(), issueId }),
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
        ({ serviceId, clearCache = false }) =>
          deployToRender({ token: renderToken(), serviceId: serviceId || renderServiceId(), clearCache }),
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
        ({ name, type = "model", private: isPrivate = false }) =>
          createHuggingFaceRepo({ token: huggingFaceToken(), name, type, isPrivate }),
      ),
    );
  }
  return tools;
}

let loginCache = { at: 0, login: null };

// The Top 10 coding connectors, in rank order. `configured` is computed
// fresh from server env on every call; `detail` is a safe, non-secret
// hint (account/team/host names only) and `env` names the variable(s)
// the owner must set. No token value is ever included.
export function connectorCatalog() {
  const netlifySite = netlifySiteId();
  const sentryOrgName = sentryOrg();
  const supabaseHost = (() => {
    try {
      return supabaseUrl() ? new URL(supabaseUrl()).hostname : null;
    } catch {
      return null;
    }
  })();
  return [
    {
      id: "github",
      name: "GitHub",
      blurb: "Code hosting — create repos, commit files, list issues",
      env: "GITHUB_TOKEN",
      configured: !!githubToken(),
      detail: githubToken()
        ? loginCache.login
          ? `@${loginCache.login}`
          : "token configured"
        : null,
    },
    {
      id: "vercel",
      name: "Vercel",
      blurb: "Deploy frontends and websites to production",
      env: "VERCEL_TOKEN",
      configured: !!vercelToken(),
      detail: vercelToken()
        ? vercelTeamId()
          ? "team configured"
          : "personal account"
        : null,
    },
    {
      id: "netlify",
      name: "Netlify",
      blurb: "Deploy static/JAMstack sites, alternative to Vercel",
      env: "NETLIFY_AUTH_TOKEN + NETLIFY_SITE_ID",
      configured: !!netlifyToken(),
      detail: netlifyToken()
        ? netlifySite
          ? "default site set"
          : "token only — set NETLIFY_SITE_ID"
        : null,
    },
    {
      id: "gitlab",
      name: "GitLab",
      blurb: "Second Git host — projects, commits and CI repos",
      env: "GITLAB_TOKEN",
      configured: !!gitlabToken(),
      detail: gitlabToken()
        ? (() => {
            try {
              return new URL(gitlabBaseUrl()).hostname;
            } catch {
              return "GitLab instance";
            }
          })()
        : null,
    },
    {
      id: "supabase",
      name: "Supabase",
      blurb: "Postgres backend — query and insert table rows",
      env: "SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY",
      configured: !!(supabaseUrl() && supabaseServiceKey()),
      detail:
        supabaseUrl() && supabaseServiceKey()
          ? supabaseHost
          : supabaseUrl() || supabaseServiceKey()
            ? "both URL and key are required"
            : null,
    },
    {
      id: "neon",
      name: "Neon",
      blurb: "Serverless Postgres — run SQL statements",
      env: "NEON_CONNECTION_STRING",
      configured: !!neonConnectionString(),
      detail: neonConnectionString() ? "connection string configured" : null,
    },
    {
      id: "cloudflare",
      name: "Cloudflare",
      blurb: "DNS — list and update records for custom domains",
      env: "CLOUDFLARE_API_TOKEN",
      configured: !!cloudflareToken(),
      detail: cloudflareToken()
        ? cloudflareZoneId()
          ? "default zone set"
          : "token only — set CLOUDFLARE_ZONE_ID"
        : null,
    },
    {
      id: "sentry",
      name: "Sentry",
      blurb: "Error monitoring — list and resolve production issues",
      env: "SENTRY_AUTH_TOKEN + SENTRY_ORG",
      configured: !!(sentryToken() && sentryOrgName),
      detail:
        sentryToken() && sentryOrgName
          ? `org ${sentryOrgName}`
          : sentryToken() || sentryOrgName
            ? "token and org are both required"
            : null,
    },
    {
      id: "render",
      name: "Render",
      blurb: "Deploy backends/APIs — trigger service deploys",
      env: "RENDER_API_TOKEN + RENDER_SERVICE_ID",
      configured: !!renderToken(),
      detail: renderToken()
        ? renderServiceId()
          ? "default service set"
          : "token only — set RENDER_SERVICE_ID"
        : null,
    },
    {
      id: "huggingface",
      name: "Hugging Face",
      blurb: "ML models, datasets and Spaces — search and create repos",
      env: "HUGGINGFACE_TOKEN",
      configured: !!huggingFaceToken(),
      detail: huggingFaceToken() ? "token configured" : null,
    },
  ];
}

// Boolean-only status for the Connectors panel; never exposes tokens.
// The legacy `github`/`vercel` fields stay for older panel code.
export async function connectorsStatus() {
  const token = githubToken();
  if (token && Date.now() - loginCache.at > 60000) {
    let login = null;
    try {
      login = (await gh(token, "/user"))?.login || null;
    } catch {
      login = null;
    }
    loginCache = { at: Date.now(), login };
  }
  const repo = defaultGithubRepo();
  return {
    connectors: connectorCatalog(),
    github: {
      configured: !!token,
      login: token ? loginCache.login : null,
      defaultRepo: repo ? `${repo.owner}/${repo.repo}` : null,
    },
    vercel: {
      configured: !!vercelToken(),
      team: vercelTeamId() ? "team configured" : "personal account",
    },
  };
}
