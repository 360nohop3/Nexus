import { tool, string } from "./core.mjs";
import { fail } from "./web.mjs";

// GitHub + Vercel connectors. Tokens are server-only env configuration
// (GITHUB_TOKEN / VERCEL_TOKEN), following the same pattern as FAL_KEY:
// the tools simply do not exist for the model until the owner configures
// them, and no credential ever reaches the browser. With them set, Nexus
// can commit the files it creates straight to a GitHub repo and deploy
// them to Vercel from chat — no ZIP download/upload round-trip.

export const githubToken = () =>
  (process.env.GITHUB_TOKEN || process.env.NEXUS_GITHUB_TOKEN || "").trim();
export const vercelToken = () => (process.env.VERCEL_TOKEN || "").trim();
export const vercelTeamId = () =>
  (process.env.VERCEL_TEAM_ID || "").trim() || null;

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
        body?.message || body?.error?.message || "unknown error"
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
  return tools;
}

let loginCache = { at: 0, login: null };
// Boolean-only status for the Connectors panel; never exposes tokens.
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
