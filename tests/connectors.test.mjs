import test from "node:test";
import assert from "node:assert/strict";
import AdmZip from "adm-zip";
import {
  commitFiles,
  createGitHubRepo,
  deployFiles,
  parseRepo,
  resolveConnectorFiles,
  connectorsStatus,
  connectorCatalog,
  listGitHubIssues,
  deployFilesToNetlify,
  deployToRender,
  listGitLabProjects,
  createGitLabProject,
  commitFilesToGitLab,
  querySupabaseTable,
  insertSupabaseRows,
  neonSql,
  listSentryIssues,
  resolveSentryIssue,
  listCloudflareDns,
  upsertCloudflareDns,
  hfSearch,
  createHuggingFaceRepo,
  classifyNeonSql,
  listVercelProjects,
  approvalHash,
  createApproval,
  consumeApproval,
} from "../src/lib/connectors.mjs";
import { Readable } from "node:stream";
import { createHash, createHmac, randomUUID } from "node:crypto";
import fs from "node:fs";
import approveRoute from "../src/pages/api/connectors/approve.js";
import { registry, toolDiagnostics } from "../src/lib/tools.mjs";

const jsonRes = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

function mockFetch(handler) {
  const calls = [];
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const call = {
      url: String(url),
      method: opts.method || "GET",
      body:
        typeof opts.body === "string"
          ? JSON.parse(opts.body)
          : opts.body ?? null,
      headers: opts.headers || {},
    };
    calls.push(call);
    return handler(call);
  };
  return {
    calls,
    restore: () => {
      globalThis.fetch = prev;
    },
  };
}

function withEnv(values, fn) {
  return async () => {
    const saved = {};
    for (const k of Object.keys(values)) {
      saved[k] = process.env[k];
      if (values[k] == null) delete process.env[k];
      else process.env[k] = values[k];
    }
    try {
      await fn();
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v == null) delete process.env[k];
        else process.env[k] = v;
      }
    }
  };
}

test("parseRepo accepts owner/name and GitHub URLs, rejects the rest", () => {
  assert.deepEqual(parseRepo("octo/site"), { owner: "octo", repo: "site" });
  assert.deepEqual(parseRepo("https://github.com/octo/site.git"), {
    owner: "octo",
    repo: "site",
  });
  assert.equal(parseRepo("noslash"), null);
  assert.equal(parseRepo("a/b/c"), null);
  assert.equal(parseRepo("../site"), null);
  assert.equal(parseRepo(""), null);
});

test("commitFiles creates a missing branch and commits new files", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.url === "https://api.github.com/repos/octo/site")
      return jsonRes({ default_branch: "main" });
    if (call.url.endsWith("/git/ref/heads/feature-x"))
      return jsonRes({ message: "Not Found" }, 404);
    if (call.url.endsWith("/git/ref/heads/main"))
      return jsonRes({ object: { sha: "abc123" } });
    if (call.url.endsWith("/git/refs")) return jsonRes({ ref: "refs/heads/feature-x" }, 201);
    if (call.url.includes("/contents/index.html") && call.method === "GET")
      return jsonRes({ message: "Not Found" }, 404);
    if (call.url.includes("/contents/index.html") && call.method === "PUT")
      return jsonRes(
        { content: { html_url: "https://github.com/octo/site/blob/feature-x/index.html" } },
        201,
      );
    throw Error("unexpected " + call.url);
  });
  try {
    const result = await commitFiles({
      token: "t",
      owner: "octo",
      repo: "site",
      branch: "feature-x",
      message: "Add site",
      files: [{ path: "index.html", content: Buffer.from("<h1>Hi</h1>") }],
    });
    assert.match(result.committed, /octo\/site@feature-x/);
    assert.deepEqual(result.files, ["index.html"]);
    assert.ok(result.urls[0].includes("/blob/feature-x/index.html"));
    const createRef = calls.find((c) => c.url.endsWith("/git/refs"));
    assert.equal(createRef.body.sha, "abc123");
    assert.equal(createRef.body.ref, "refs/heads/feature-x");
    const put = calls.find((c) => c.method === "PUT");
    assert.equal(put.body.branch, "feature-x");
    assert.equal(put.body.sha, undefined);
    assert.equal(
      Buffer.from(put.body.content, "base64").toString(),
      "<h1>Hi</h1>",
    );
  } finally {
    restore();
  }
});

test("commitFiles updates existing files with their sha", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.url === "https://api.github.com/repos/octo/site")
      return jsonRes({ default_branch: "main" });
    if (call.url.endsWith("/git/ref/heads/main"))
      return jsonRes({ object: { sha: "head1" } });
    if (call.url.includes("/contents/app.js") && call.method === "GET")
      return jsonRes({ sha: "deadbeef" });
    if (call.url.includes("/contents/app.js") && call.method === "PUT")
      return jsonRes({ content: { html_url: "https://github.com/octo/site/blob/main/app.js" } });
    throw Error("unexpected " + call.url);
  });
  try {
    const result = await commitFiles({
      token: "t",
      owner: "octo",
      repo: "site",
      message: "Update app",
      files: [{ path: "app.js", content: Buffer.from("x=1") }],
    });
    assert.match(result.committed, /@main/);
    assert.equal(calls.find((c) => c.method === "PUT").body.sha, "deadbeef");
  } finally {
    restore();
  }
});

test("commitFiles seeds an empty repository's first commit on the default branch", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url === "https://api.github.com/repos/octo/r")
      return jsonRes({ default_branch: "main", size: 0 });
    if (call.method === "GET" && call.url.includes("/git/ref/heads/"))
      return jsonRes({ message: "Not Found" }, 404);
    if (call.method === "GET" && call.url.includes("/contents/"))
      return jsonRes({ message: "Not Found" }, 404);
    if (call.method === "PUT" && call.url.includes("/contents/"))
      return jsonRes({ content: { path: "index.html", html_url: "https://github.com/octo/r/blob/main/index.html" } }, 201);
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await commitFiles({
      token: "t",
      owner: "octo",
      repo: "r",
      message: "init",
      files: [{ path: "index.html", content: Buffer.from("<h1>hi</h1>") }],
    });
    assert.equal(result.branch, "main");
    assert.match(result.committed, /Committed 1 file\(s\) to octo\/r@main/);
    const puts = calls.filter((c) => c.method === "PUT");
    assert.equal(puts.length, 1);
    assert.equal(puts[0].body.branch, "main", "first commit must target the default branch");
    assert.equal(puts[0].body.sha, undefined, "new files are created without a sha");
  } finally {
    restore();
  }
});

test("commitFiles honors a requested branch in an empty repository", async () => {
  let seeded = false;
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url === "https://api.github.com/repos/octo/r")
      return jsonRes({ default_branch: "main", size: 0 });
    if (call.method === "GET" && call.url.includes("/git/ref/heads/main"))
      return seeded ? jsonRes({ object: { sha: "abc" } }) : jsonRes({ message: "Not Found" }, 404);
    if (call.method === "GET" && call.url.includes("/git/ref/heads/"))
      return jsonRes({ message: "Not Found" }, 404);
    if (call.method === "GET" && call.url.includes("/contents/"))
      return jsonRes({ message: "Not Found" }, 404);
    if (call.method === "PUT" && call.url.includes("/contents/")) {
      seeded = true;
      return jsonRes({ content: { path: "index.html", html_url: "https://github.com/octo/r/blob/main/index.html" } }, 201);
    }
    if (call.method === "POST" && call.url === "https://api.github.com/repos/octo/r/git/refs")
      return jsonRes({ ref: "refs/heads/dev" }, 201);
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await commitFiles({
      token: "t",
      owner: "octo",
      repo: "r",
      branch: "dev",
      message: "init",
      files: [{ path: "index.html", content: Buffer.from("<h1>hi</h1>") }],
    });
    assert.equal(result.branch, "dev");
    const puts = calls.filter((c) => c.method === "PUT");
    assert.equal(puts[0].body.branch, "main", "root commit seeds the default branch");
    const refPosts = calls.filter((c) => c.method === "POST" && c.url.endsWith("/git/refs"));
    assert.equal(refPosts.length, 1);
    assert.deepEqual(refPosts[0].body, { ref: "refs/heads/dev", sha: "abc" });
  } finally {
    restore();
  }
});

test("commitFiles retries empty-repo seeding without the branch parameter", async () => {
  let puts = 0;
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url === "https://api.github.com/repos/octo/r")
      return jsonRes({ default_branch: "main", size: 0 });
    if (call.method === "GET" && call.url.includes("/git/ref/heads/"))
      return jsonRes({ message: "Git Repository is empty" }, 409);
    if (call.method === "GET" && call.url.includes("/contents/"))
      return jsonRes({ message: "Not Found" }, 404);
    if (call.method === "PUT" && call.url.includes("/contents/")) {
      puts += 1;
      if (call.body.branch)
        return jsonRes({ message: "Reference does not exist" }, 422);
      return jsonRes({ content: { path: "index.html", html_url: "https://github.com/octo/r/blob/main/index.html" } }, 201);
    }
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await commitFiles({
      token: "t",
      owner: "octo",
      repo: "r",
      message: "init",
      files: [{ path: "index.html", content: Buffer.from("<h1>hi</h1>") }],
    });
    assert.equal(result.branch, "main");
    assert.equal(puts, 2, "first attempt names the branch, retry omits it");
    const putBodies = calls.filter((c) => c.method === "PUT").map((c) => c.body);
    assert.equal(putBodies[0].branch, "main");
    assert.equal("branch" in putBodies[1], false, "retry must omit the branch parameter");
  } finally {
    restore();
  }
});

test("commitFiles surfaces GitHub errors as safe messages", async () => {
  const { restore } = mockFetch(() => jsonRes({ message: "Forbidden" }, 403));
  try {
    await assert.rejects(
      commitFiles({
        token: "t",
        owner: "octo",
        repo: "site",
        message: "x",
        files: [{ path: "a.txt", content: Buffer.from("a") }],
      }),
      /GitHub request failed \(HTTP 403\): Forbidden/,
    );
  } finally {
    restore();
  }
});

test("createGitHubRepo posts to /user/repos", async () => {
  const { calls, restore } = mockFetch((call) => {
    assert.equal(call.url, "https://api.github.com/user/repos");
    assert.equal(call.method, "POST");
    return jsonRes(
      {
        full_name: "octo/new-site",
        html_url: "https://github.com/octo/new-site",
        default_branch: "main",
      },
      201,
    );
  });
  try {
    const result = await createGitHubRepo({ token: "t", name: "new-site", isPrivate: true });
    assert.match(result.committed, /octo\/new-site/);
    assert.equal(calls[0].body.private, true);
  } finally {
    restore();
  }
});

test("API errors surface the provider's detail message, not just its headline", async () => {
  const { restore } = mockFetch((call) => {
    if (call.method === "POST" && call.url === "https://api.github.com/user/repos")
      return jsonRes(
        {
          message: "Repository creation failed.",
          errors: [
            {
              resource: "Repository",
              field: "name",
              code: "custom",
              message: "name already exists on this account",
            },
          ],
        },
        422,
      );
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    await assert.rejects(
      createGitHubRepo({ token: "t", name: "taken", isPrivate: true }),
      /422.*Repository creation failed\..*name already exists on this account/,
    );
  } finally {
    restore();
  }
});

test("deployFiles creates a v13 deployment and polls until PROMOTED", async () => {
  let polls = 0;
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url.startsWith("https://api.vercel.com/v9/projects/"))
      return jsonRes({ error: { message: "not found" } }, 404);
    if (call.method === "POST" && call.url.startsWith("https://api.vercel.com/v13/deployments"))
      return jsonRes({ id: "d1", url: "mysite.vercel.app", readyState: "BUILDING" }, 201);
    if (call.url.startsWith("https://api.vercel.com/v13/deployments/d1")) {
      polls++;
      if (polls === 1) return jsonRes({ readyState: "BUILDING" });
      // READY alone does not serve production traffic yet.
      if (polls === 2) return jsonRes({ readyState: "READY", url: "mysite.vercel.app" });
      return jsonRes({ readyState: "READY", readySubstate: "PROMOTED", url: "mysite.vercel.app" });
    }
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await deployFiles({
      token: "t",
      teamId: null,
      name: "My Site!",
      files: [{ path: "index.html", content: Buffer.from("<h1>Hi</h1>") }],
      pollIntervalMs: 1,
      timeoutMs: 5000,
      sleep: async () => {},
    });
    assert.equal(result.url, "https://mysite.vercel.app");
    assert.match(result.deployed, /mysite\.vercel\.app/);
    assert.equal(polls, 3, "READY without PROMOTED must keep polling");
    const created = calls.find((c) => c.method === "POST");
    assert.ok(created.url.startsWith("https://api.vercel.com/v13/deployments"));
    assert.equal(created.body.target, "production");
    assert.equal(created.body.name, "my-site");
    assert.equal(created.body.files[0].encoding, "base64");
    assert.equal(created.body.projectSettings.framework, null);
    assert.equal(created.body.files[0].file, "index.html");
    assert.equal(
      Buffer.from(created.body.files[0].data, "base64").toString(),
      "<h1>Hi</h1>",
    );
  } finally {
    restore();
  }
});

test("deployFiles fails when the deployment errors", async () => {
  const { restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url.startsWith("https://api.vercel.com/v9/projects/"))
      return jsonRes({ error: { message: "not found" } }, 404);
    if (call.method === "POST" && call.url.startsWith("https://api.vercel.com/v13/deployments"))
      return jsonRes({ id: "d2", url: "x.vercel.app", readyState: "BUILDING" }, 201);
    return jsonRes({ readyState: "ERROR", errorMessage: "build exploded" });
  });
  try {
    await assert.rejects(
      deployFiles({
        token: "t",
        name: "x",
        files: [{ path: "index.html", content: Buffer.from("hi") }],
        pollIntervalMs: 1,
        timeoutMs: 5000,
        sleep: async () => {},
      }),
      /Vercel deployment failed: build exploded/,
    );
  } finally {
    restore();
  }
});

test("resolveConnectorFiles uses inline content or conversation files", () => {
  const available = new Map([["index.html", Buffer.from("<p>old</p>")]]);
  const resolved = resolveConnectorFiles(
    [
      { name: "index.html" },
      { name: "note.txt", content: "hello" },
      { name: "index.html", path: "pages/home.html" },
    ],
    available,
  );
  assert.equal(resolved[0].content.toString(), "<p>old</p>");
  assert.equal(resolved[1].content.toString(), "hello");
  assert.equal(resolved[2].path, "pages/home.html");
  assert.throws(
    () => resolveConnectorFiles([{ name: "missing.txt" }], available),
    /not among this conversation's files/,
  );
  assert.throws(
    () => resolveConnectorFiles([{ name: "x", path: "../evil.txt", content: "y" }], available),
    /Unsafe file path/,
  );
});

test(
  "connector tools are registered only when their tokens are configured",
  withEnv(
    { GITHUB_TOKEN: null, NEXUS_GITHUB_TOKEN: null, VERCEL_TOKEN: null },
    async () => {
      let names = registry("").map((t) => t.spec.function.name);
      assert.ok(!names.includes("commit_to_github"));
      assert.ok(!names.includes("deploy_to_vercel"));
      assert.equal(toolDiagnostics().disabled.commit_to_github, "Set GITHUB_TOKEN");
      process.env.GITHUB_TOKEN = "gh-test";
      process.env.VERCEL_TOKEN = "vc-test";
      names = registry("").map((t) => t.spec.function.name);
      assert.ok(names.includes("commit_to_github"));
      assert.ok(names.includes("create_github_repo"));
      assert.ok(names.includes("deploy_to_vercel"));
      assert.equal(toolDiagnostics().disabled.commit_to_github, undefined);
    },
  ),
);

test(
  "connectorsStatus reports booleans and the login without tokens",
  withEnv({ GITHUB_TOKEN: null, NEXUS_GITHUB_TOKEN: null, VERCEL_TOKEN: null }, async () => {
    const off = await connectorsStatus();
    assert.equal(off.github.configured, false);
    assert.equal(off.vercel.configured, false);
    process.env.GITHUB_TOKEN = "gh-test";
    process.env.NEXUS_GITHUB_REPO = "octo/site";
    const { restore } = mockFetch((call) => {
      assert.equal(call.url, "https://api.github.com/user");
      assert.equal(call.headers.Authorization, "Bearer gh-test");
      return jsonRes({ login: "octo" });
    });
    try {
      const on = await connectorsStatus();
      assert.equal(on.github.configured, true);
      assert.equal(on.github.login, "octo");
      assert.equal(on.github.defaultRepo, "octo/site");
    } finally {
      restore();
    }
  }),
);

// --- Top 10 coding connectors ---------------------------------------------------

const ALL_CONNECTOR_ENVS = [
  "GITHUB_TOKEN", "NEXUS_GITHUB_TOKEN", "NEXUS_GITHUB_REPO",
  "VERCEL_TOKEN", "VERCEL_TEAM_ID",
  "NETLIFY_AUTH_TOKEN", "NETLIFY_SITE_ID",
  "GITLAB_TOKEN", "GITLAB_URL",
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_KEY",
  "NEON_CONNECTION_STRING",
  "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID",
  "SENTRY_AUTH_TOKEN", "SENTRY_ORG",
  "RENDER_API_TOKEN", "RENDER_SERVICE_ID",
  "HUGGINGFACE_TOKEN", "HF_TOKEN",
];
const clearConnectorEnvs = () =>
  Object.fromEntries(ALL_CONNECTOR_ENVS.map((k) => [k, null]));

const setAllConnectorEnvs = () => {
  process.env.GITHUB_TOKEN = "gh-secret-token";
  process.env.VERCEL_TOKEN = "vc-secret-token";
  process.env.NETLIFY_AUTH_TOKEN = "nt-secret-token";
  process.env.NETLIFY_SITE_ID = "site-123";
  process.env.GITLAB_TOKEN = "gl-secret-token";
  process.env.SUPABASE_URL = "https://proj.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb-secret-token";
  process.env.NEON_CONNECTION_STRING = "postgres://u:p@ep-foo-pooler.aws.neon.tech/db?sslmode=require";
  process.env.CLOUDFLARE_API_TOKEN = "cf-secret-token";
  process.env.CLOUDFLARE_ZONE_ID = "0123456789abcdef0123456789abcdef";
  process.env.SENTRY_AUTH_TOKEN = "se-secret-token";
  process.env.SENTRY_ORG = "acme";
  process.env.RENDER_API_TOKEN = "rd-secret-token";
  process.env.RENDER_SERVICE_ID = "srv-123";
  process.env.HUGGINGFACE_TOKEN = "hf-secret-token";
};

const ALL_CONNECTOR_TOOLS = [
  "commit_to_github", "commit_zip_to_github", "create_github_repo", "list_github_issues",
  "deploy_to_vercel", "deploy_to_netlify",
  "list_gitlab_projects", "create_gitlab_project", "commit_to_gitlab",
  "supabase_query", "supabase_insert", "neon_sql",
  "cloudflare_list_dns", "cloudflare_upsert_dns",
  "sentry_list_issues", "sentry_resolve_issue",
  "deploy_to_render", "hf_search", "hf_create_repo",
];

test(
  "connector catalog lists the Top 10 coding connectors in rank order, booleans only",
  withEnv(clearConnectorEnvs(), async () => {
    const off = connectorCatalog();
    assert.deepEqual(
      off.map((c) => c.id),
      ["github", "vercel", "netlify", "gitlab", "supabase", "neon", "cloudflare", "sentry", "render", "huggingface"],
    );
    assert.ok(off.every((c) => c.configured === false));
    setAllConnectorEnvs();
    const { restore } = mockFetch((call) => {
      if (call.url === "https://api.github.com/user") return jsonRes({ login: "octo" });
      if (call.url === "https://api.vercel.com/v2/user") return jsonRes({ user: { username: "octo" } });
      if (call.url === "https://api.netlify.com/api/v1/user") return jsonRes({ full_name: "Octo" });
      if (call.url.startsWith("https://gitlab.com/api/v4/user")) return jsonRes({ username: "octo" });
      if (call.url.startsWith("https://proj.supabase.co/rest/v1/")) return jsonRes({});
      if (call.url === "https://ep-foo.aws.neon.tech/sql") return jsonRes({ rows: [{ "?column?": 1 }], rowCount: 1, fields: [{ name: "?column?" }] });
      if (call.url === "https://api.cloudflare.com/client/v4/user/tokens/verify") return jsonRes({ success: true, result: { status: "active" } });
      if (call.url === "https://sentry.io/api/0/organizations/") return jsonRes([{ slug: "acme" }]);
      if (call.url.startsWith("https://api.render.com/v1/services")) return jsonRes([{}]);
      if (call.url === "https://huggingface.co/api/whoami-v2") return jsonRes({ user: "octo" });
      throw Error("unexpected " + call.url);
    });
    try {
      const on = await connectorsStatus();
      assert.equal(on.connectors.length, 10);
      assert.ok(on.connectors.every((c) => c.status === "connected" && c.configured === true));
      assert.match(on.connectors[0].detail, /@/);
      const serialized = JSON.stringify(on);
      assert.ok(!serialized.includes("secret-token"), "no token value may leak into status");
      // Legacy fields stay for older panels.
      assert.equal(on.github.configured, true);
      assert.equal(on.vercel.configured, true);
    } finally {
      restore();
    }
  }),
);

test(
  "all connector tools register only when every env var is set",
  withEnv(clearConnectorEnvs(), async () => {
    let names = registry("").map((t) => t.spec.function.name);
    for (const toolName of ALL_CONNECTOR_TOOLS) assert.ok(!names.includes(toolName), toolName);
    const disabled = toolDiagnostics().disabled;
    assert.equal(disabled.deploy_to_netlify, "Set NETLIFY_AUTH_TOKEN");
    assert.equal(disabled.commit_to_gitlab, "Set GITLAB_TOKEN");
    assert.equal(disabled.supabase_query, "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
    assert.equal(disabled.neon_sql, "Set NEON_CONNECTION_STRING");
    assert.equal(disabled.cloudflare_upsert_dns, "Set CLOUDFLARE_API_TOKEN");
    assert.equal(disabled.sentry_resolve_issue, "Set SENTRY_AUTH_TOKEN and SENTRY_ORG");
    assert.equal(disabled.deploy_to_render, "Set RENDER_API_TOKEN");
    assert.equal(disabled.hf_search, "Set HUGGINGFACE_TOKEN");
    setAllConnectorEnvs();
    names = registry("").map((t) => t.spec.function.name);
    for (const toolName of ALL_CONNECTOR_TOOLS) assert.ok(names.includes(toolName), toolName);
  }),
);

test("listGitHubIssues maps issues and pull requests", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.url === "https://api.github.com/repos/octo/site/issues?state=open&per_page=5")
      return jsonRes([
        { number: 7, title: "Bug", state: "open", html_url: "https://github.com/octo/site/issues/7", labels: [{ name: "bug" }], user: { login: "octo" } },
        { number: 8, title: "Feat", state: "open", html_url: "https://github.com/octo/site/pull/8", labels: [], pull_request: {} },
      ]);
    throw Error("unexpected " + call.url);
  });
  try {
    const result = await listGitHubIssues({ token: "t", owner: "octo", repo: "site", limit: 5 });
    assert.equal(result.issues.length, 2);
    assert.equal(result.issues[0].number, 7);
    assert.deepEqual(result.issues[0].labels, ["bug"]);
    assert.equal(result.issues[1].isPullRequest, true);
    assert.equal(calls.length, 1);
  } finally {
    restore();
  }
});

test("deployFilesToNetlify uploads a ZIP and polls until ready", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "POST" && call.url === "https://api.netlify.com/api/v1/sites/site-123/deploys")
      return jsonRes({ id: "dep1", ssl_url: "mysite.netlify.app", state: "processing" }, 201);
    if (call.method === "GET" && call.url === "https://api.netlify.com/api/v1/deploys/dep1")
      return jsonRes({ id: "dep1", ssl_url: "mysite.netlify.app", state: "ready" });
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await deployFilesToNetlify({
      token: "nt",
      siteId: "site-123",
      files: [{ path: "index.html", content: Buffer.from("<h1>Hi</h1>") }],
      pollIntervalMs: 1,
      timeoutMs: 5000,
      sleep: async () => {},
    });
    assert.equal(result.url, "https://mysite.netlify.app");
    const post = calls[0];
    assert.equal(post.headers["Content-Type"], "application/zip");
    assert.ok(Buffer.isBuffer(post.body));
    const entries = new AdmZip(post.body).getEntries().map((e) => e.entryName);
    assert.deepEqual(entries, ["index.html"]);
  } finally {
    restore();
  }
});

test("deployToRender triggers a deploy and polls until live", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "POST" && call.url === "https://api.render.com/v1/services/srv-1/deploys")
      return jsonRes({ id: "dep-9", status: "build_in_progress" }, 201);
    if (call.method === "GET" && call.url === "https://api.render.com/v1/services/srv-1/deploys/dep-9")
      return jsonRes({ id: "dep-9", status: "live" });
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await deployToRender({
      token: "rd",
      serviceId: "srv-1",
      pollIntervalMs: 1,
      timeoutMs: 5000,
      sleep: async () => {},
    });
    assert.equal(result.status, "live");
    assert.equal(calls[0].body.clearCache, "do_not_clear");
  } finally {
    restore();
  }
});

test("deployToRender fails cleanly when the build fails", async () => {
  const { restore } = mockFetch((call) => {
    if (call.method === "POST") return jsonRes({ id: "dep-2", status: "build_in_progress" }, 201);
    return jsonRes({ id: "dep-2", status: "build_failed" });
  });
  try {
    await assert.rejects(
      deployToRender({ token: "rd", serviceId: "srv-1", pollIntervalMs: 1, timeoutMs: 5000, sleep: async () => {} }),
      /Render deployment failed \(status build_failed\)/,
    );
  } finally {
    restore();
  }
});

test("GitLab list and create projects", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url.startsWith("https://gitlab.com/api/v4/projects?"))
      return jsonRes([{ path_with_namespace: "grp/proj", name: "Proj", visibility: "private", default_branch: "main", web_url: "https://gitlab.com/grp/proj" }]);
    if (call.method === "POST" && call.url === "https://gitlab.com/api/v4/projects")
      return jsonRes({ path_with_namespace: "grp/new-proj", name: "New", web_url: "https://gitlab.com/grp/new-proj" }, 201);
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const listed = await listGitLabProjects({ token: "gl", search: "pro" });
    assert.equal(listed.projects[0].path, "grp/proj");
    const created = await createGitLabProject({ token: "gl", name: "New" });
    assert.equal(created.repo, "grp/new-proj");
    assert.equal(calls[1].body.visibility, "private");
  } finally {
    restore();
  }
});

test("commitFilesToGitLab creates the branch then creates the file", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url === "https://gitlab.com/api/v4/projects/grp%2Fproj")
      return jsonRes({ default_branch: "main", path_with_namespace: "grp/proj" });
    if (call.method === "GET" && call.url.includes("/repository/branches/feature-x"))
      return jsonRes({ message: "404 Branch Not Found" }, 404);
    if (call.method === "POST" && call.url.endsWith("/repository/branches"))
      return jsonRes({ name: "feature-x" }, 201);
    if (call.method === "GET" && call.url.includes("/repository/files/index.html"))
      return jsonRes({ message: "404 File Not Found" }, 404);
    if (call.method === "POST" && call.url.includes("/repository/files/index.html"))
      return jsonRes({ web_url: "https://gitlab.com/grp/proj/-/blob/feature-x/index.html" }, 201);
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await commitFilesToGitLab({
      token: "gl",
      project: "grp/proj",
      branch: "feature-x",
      message: "Add site",
      files: [{ path: "index.html", content: Buffer.from("<h1>Hi</h1>") }],
    });
    assert.match(result.committed, /grp\/proj@feature-x/);
    const branchPost = calls.find((c) => c.method === "POST" && c.url.endsWith("/repository/branches"));
    assert.equal(branchPost.body.ref, "main");
    const filePost = calls.find((c) => c.method === "POST" && c.url.includes("/repository/files/index.html"));
    assert.equal(filePost.body.encoding, "base64");
    assert.equal(Buffer.from(filePost.body.content, "base64").toString(), "<h1>Hi</h1>");
  } finally {
    restore();
  }
});

test("Supabase query builds the PostgREST request; insert posts rows", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET") return jsonRes([{ id: 1, name: "A" }]);
    if (call.method === "POST") return jsonRes([{ id: 2, name: "B" }], 201);
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const queried = await querySupabaseTable({
      url: "https://proj.supabase.co",
      key: "sb-secret",
      table: "users",
      select: "id,name",
      filterColumn: "status",
      filterOperator: "eq",
      filterValue: "active",
      limit: 2,
    });
    assert.equal(queried.rows[0].name, "A");
    const get = calls[0];
    assert.ok(get.url.startsWith("https://proj.supabase.co/rest/v1/users?"));
    assert.equal(new URL(get.url).searchParams.get("status"), "eq.active");
    assert.equal(get.headers.apikey, "sb-secret");
    assert.equal(get.headers.Range, "0-1");
    const inserted = await insertSupabaseRows({
      url: "https://proj.supabase.co",
      key: "sb-secret",
      table: "users",
      rows: [{ name: "B" }],
    });
    assert.equal(inserted.rows[0].id, 2);
    assert.deepEqual(calls[1].body, [{ name: "B" }]);
  } finally {
    restore();
  }
});

test("Supabase connector rejects unsafe identifiers and operators", async () => {
  await assert.rejects(
    querySupabaseTable({ url: "https://proj.supabase.co", key: "k", table: "users; DROP TABLE users" }),
    /Invalid table/,
  );
  await assert.rejects(
    querySupabaseTable({ url: "https://proj.supabase.co", key: "k", table: "users", filterColumn: "id", filterOperator: "regex" }),
    /Unsupported filter operator/,
  );
});

test("neonSql posts one parameterized statement to the pooled host endpoint", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.url === "https://ep-foo.aws.neon.tech/sql")
      return jsonRes({ rows: [{ id: 7 }], rowCount: 1, fields: [{ name: "id" }] });
    throw Error("unexpected " + call.url);
  });
  try {
    const result = await neonSql({
      connectionString: "postgres://u:p@ep-foo-pooler.aws.neon.tech/db?sslmode=require",
      query: "SELECT * FROM users WHERE id = $1;",
      params: [7],
    });
    assert.equal(result.rows[0].id, 7);
    assert.equal(calls[0].body.query, "SELECT * FROM users WHERE id = $1");
    assert.deepEqual(calls[0].body.params, [7]);
    assert.match(calls[0].headers["Neon-Connection-String"], /ep-foo-pooler/);
  } finally {
    restore();
  }
  await assert.rejects(
    neonSql({ connectionString: "postgres://u:p@ep-foo.aws.neon.tech/db", query: "SELECT 1; SELECT 2" }),
    /one SQL statement/,
  );
});

test("Sentry list maps issues and resolve sends status=resolved", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.url.includes("/shortids/"))
      return jsonRes({ groupId: "123", projectSlug: "proj", organizationSlug: "acme" });
    if (call.method === "GET")
      return jsonRes([{ id: 123, shortId: "PROJ-1", title: "TypeError boom", level: "error", count: "42", permalink: "https://sentry.io/issues/123" }]);
    if (call.method === "PUT")
      return jsonRes({ id: 123, shortId: "PROJ-1", status: "resolved" });
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const listed = await listSentryIssues({ token: "se", org: "acme" });
    assert.ok(calls[0].url.startsWith("https://sentry.io/api/0/organizations/acme/issues/"));
    assert.equal(listed.issues[0].id, "123");
    assert.equal(listed.issues[0].title, "TypeError boom");
    const resolved = await resolveSentryIssue({ token: "se", org: "acme", issueId: "PROJ-1" });
    assert.equal(resolved.issue.status, "resolved");
    assert.ok(
      calls.some((c) => c.url.includes("/organizations/acme/shortids/PROJ-1/")),
      "short id must be resolved to the numeric id first",
    );
    const put = calls.find((c) => c.method === "PUT");
    assert.ok(put.url.startsWith("https://sentry.io/api/0/organizations/acme/issues/123/"));
    assert.deepEqual(put.body, { status: "resolved" });
  } finally {
    restore();
  }
});

test("Cloudflare DNS upsert creates, then updates preserving proxied", async () => {
  const zone = "0123456789abcdef0123456789abcdef";
  const created = mockFetch((call) => {
    if (call.method === "GET") return jsonRes({ success: true, result: [] });
    if (call.method === "POST")
      return jsonRes({ success: true, result: { id: "r1", name: "www.example.com", type: "A", content: "1.2.3.4", ttl: 1, proxied: false } }, 201);
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await upsertCloudflareDns({ token: "cf", zoneId: zone, name: "www.example.com", type: "A", content: "1.2.3.4" });
    assert.match(result.summary, /created DNS A www\.example\.com/);
    assert.equal(created.calls[1].body.content, "1.2.3.4");
  } finally {
    created.restore();
  }
  const updated = mockFetch((call) => {
    if (call.method === "GET")
      return jsonRes({ success: true, result: [{ id: "r1", name: "www.example.com", type: "A", content: "1.2.3.4", ttl: 1, proxied: true }] });
    if (call.method === "PUT")
      return jsonRes({ success: true, result: { id: "r1", name: "www.example.com", type: "A", content: "5.6.7.8", ttl: 300, proxied: true } });
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await upsertCloudflareDns({ token: "cf", zoneId: zone, name: "www.example.com", type: "A", content: "5.6.7.8", ttl: 300 });
    assert.match(result.summary, /updated DNS A/);
    assert.equal(updated.calls[1].body.proxied, true);
  } finally {
    updated.restore();
  }
});

test("Cloudflare DNS list maps records", async () => {
  const { restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url.includes("/dns_records"))
      return jsonRes({ success: true, result: [{ id: "r1", name: "example.com", type: "A", content: "1.2.3.4", ttl: 1, proxied: false }] });
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await listCloudflareDns({ token: "cf", zoneId: "0123456789abcdef0123456789abcdef", type: "A" });
    assert.equal(result.records[0].content, "1.2.3.4");
  } finally {
    restore();
  }
});

test("Hugging Face search maps results and create posts the repo", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url.startsWith("https://huggingface.co/api/models?"))
      return jsonRes([{ id: "org/m1", author: "org", downloads: 10, likes: 3, pipeline_tag: "text-classification" }]);
    if (call.method === "POST" && call.url === "https://huggingface.co/api/repos/create")
      return jsonRes({ id: "org/m2", url: "https://huggingface.co/org/m2" });
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const searched = await hfSearch({ token: "hf", kind: "model", query: "sentiment" });
    assert.equal(searched.results[0].id, "org/m1");
    assert.equal(searched.results[0].pipelineTag, "text-classification");
    const created = await createHuggingFaceRepo({ token: "hf", name: "org/m2", type: "model", isPrivate: true });
    assert.equal(created.repo, "org/m2");
    assert.deepEqual(calls[1].body, { type: "model", repo_id: "org/m2", private: true });
  } finally {
    restore();
  }
});

// --- Server-enforced write confirmations ----------------------------------------

test("classifyNeonSql only allowlists true read shapes", () => {
  assert.equal(classifyNeonSql("SELECT * FROM users"), "read");
  assert.equal(classifyNeonSql("select id from t where note = 'insert into x'"), "read");
  assert.equal(classifyNeonSql("-- harmless comment\nSELECT 1"), "read");
  assert.equal(classifyNeonSql("WITH x AS (SELECT 1) SELECT * FROM x"), "read");
  assert.equal(classifyNeonSql("EXPLAIN SELECT * FROM users"), "read");
  assert.equal(classifyNeonSql("INSERT INTO t VALUES ($1)"), "write");
  assert.equal(classifyNeonSql("UPDATE t SET a = 1"), "write");
  assert.equal(classifyNeonSql("DELETE FROM t WHERE id = 1"), "write");
  assert.equal(classifyNeonSql("SELECT * INTO films_recent FROM films"), "write");
  assert.equal(
    classifyNeonSql("WITH x AS (INSERT INTO t VALUES (1) RETURNING *) SELECT * FROM x"),
    "write",
  );
  assert.equal(classifyNeonSql("EXPLAIN ANALYZE DELETE FROM t"), "write");
  assert.equal(classifyNeonSql("SELECT nextval('seq')"), "write");
  assert.equal(classifyNeonSql("DROP TABLE t"), "write");
  assert.equal(classifyNeonSql(""), "write");
});

test("approvalHash binds exact args and file contents", () => {
  const files = [{ path: "a.txt", content: Buffer.from("x") }];
  const args = { repo: "octo/site", files: [{ name: "a.txt" }] };
  const h1 = approvalHash("commit_to_github", args, files);
  assert.equal(h1, approvalHash("commit_to_github", args, files));
  assert.notEqual(
    h1,
    approvalHash("commit_to_github", args, [{ path: "a.txt", content: Buffer.from("y") }]),
  );
  assert.notEqual(
    h1,
    approvalHash("commit_to_github", { ...args, repo: "octo/other" }, files),
  );
});

test(
  "write tools do not execute until approval is consumed once",
  withEnv(clearConnectorEnvs(), async () => {
    process.env.GITHUB_TOKEN = "gh-test";
    const { calls, restore } = mockFetch((call) => {
      if (call.method === "POST" && call.url === "https://api.github.com/user/repos")
        return jsonRes({ full_name: "octo/new-repo", html_url: "https://github.com/octo/new-repo", default_branch: "main" }, 201);
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      const t = registry("").find((x) => x.spec.function.name === "create_github_repo");
      const emitted = [];
      const pending = await t.run({ name: "new-repo", private: true }, (e) => emitted.push(e));
      assert.equal(pending.approval_required, true);
      assert.equal(calls.length, 0, "nothing may execute before approval");
      assert.match(emitted[0].approval_required.target, /new-repo/);
      assert.equal(emitted[0].approval_required.connector, "github");
      assert.equal(emitted[0].approval_required.autoApprovable, true);
      const done = await consumeApproval(pending.approvalId, "approve");
      assert.equal(calls.length, 1);
      assert.equal(done.result.repo, "octo/new-repo");
      await assert.rejects(
        consumeApproval(pending.approvalId, "approve"),
        /already used/,
      );
      const pending2 = await t.run({ name: "another" }, () => {});
      const rejected = await consumeApproval(pending2.approvalId, "reject");
      assert.equal(rejected.rejected, true);
      assert.equal(calls.length, 1, "rejected actions never execute");
      const expired = createApproval({
        toolName: "x",
        target: "t",
        changes: [],
        argsHash: approvalHash("x", {}),
        execute: async () => {
          throw Error("must not run");
        },
        ttlMs: -1000,
      });
      await assert.rejects(consumeApproval(expired.id, "approve"), /expired/);
    } finally {
      restore();
    }
  }),
);

test(
  "Neon reads run directly; Neon writes wait for approval",
  withEnv(clearConnectorEnvs(), async () => {
    process.env.NEON_CONNECTION_STRING =
      "postgres://u:p@ep-foo-pooler.aws.neon.tech/db?sslmode=require";
    const { calls, restore } = mockFetch((call) => {
      if (call.url === "https://ep-foo.aws.neon.tech/sql")
        return jsonRes({ rows: [{ "?column?": 1 }], rowCount: 1, fields: [{ name: "?column?" }] });
      throw Error("unexpected " + call.url);
    });
    try {
      const t = registry("").find((x) => x.spec.function.name === "neon_sql");
      const read = await t.run({ query: "SELECT 1", params: [] }, () => {});
      assert.match(read.summary, /returned 1 row/);
      assert.equal(calls.length, 1);
      const emitted = [];
      const write = await t.run(
        { query: "DELETE FROM users WHERE id = $1", params: [3] },
        (e) => emitted.push(e),
      );
      assert.equal(write.approval_required, true);
      assert.equal(emitted[0].approval_required.connector, "neon");
      assert.equal(
        emitted[0].approval_required.autoApprovable,
        false,
        "arbitrary SQL must never be auto-approvable",
      );
      assert.equal(calls.length, 1, "SQL write must not pass as a read");
      await consumeApproval(write.approvalId, "approve");
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[1].body.params, [3]);
    } finally {
      restore();
    }
  }),
);

test(
  "signed approvals execute on a different instance; tampering and reuse fail",
  withEnv({ ...clearConnectorEnvs(), NEXUS_ACCESS_KEY: null }, async () => {
    process.env.GITHUB_TOKEN = "gh-test";
    process.env.NEXUS_ACCESS_KEY = "cross-instance-test-key";
    const { calls, restore } = mockFetch((call) => {
      if (call.method === "POST" && call.url === "https://api.github.com/user/repos")
        return jsonRes({ full_name: "octo/nexus-test-1", html_url: "https://github.com/octo/nexus-test-1", default_branch: "main" }, 201);
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      // A second module instance stands in for another serverless instance:
      // separate in-memory stores, same signing key derived from the env.
      const other = await import("../src/lib/connectors.mjs?approval-instance=other");
      const t = registry("").find((x) => x.spec.function.name === "create_github_repo");
      const emitted = [];
      const pending = await t.run({ name: "nexus-test-1", private: true }, (e) => emitted.push(e));
      assert.equal(
        emitted[0].approval_required.id,
        pending.approvalId,
        "the card event and the tool result must carry the same approval id",
      );
      assert.equal(pending.approval_required, true);
      assert.equal(calls.length, 0, "nothing may execute before approval");
      assert.ok(
        pending.approvalId.includes("."),
        "approval must be a signed token, not an instance-local id",
      );
      // Tampered payload (different repo name) must not verify anywhere.
      const [payload, sig] = pending.approvalId.split(".");
      const forged = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      forged.args.name = "attacker-repo";
      const tampered = `${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${sig}`;
      await assert.rejects(other.consumeApproval(tampered, "approve"), /confirmation link is invalid/);
      assert.equal(calls.length, 0, "tampered approvals never execute");
      // The untouched token executes on the other instance, exactly once.
      const done = await other.consumeApproval(emitted[0].approval_required.id, "approve");
      assert.equal(done.result.repo, "octo/nexus-test-1");
      assert.equal(calls.length, 1);
      assert.equal(calls[0].body.name, "nexus-test-1");
      assert.equal(calls[0].body.private, true);
      await assert.rejects(other.consumeApproval(pending.approvalId, "approve"), /already used/);
      assert.equal(calls.length, 1, "token must be single-use");
      // Reject on the other instance executes nothing.
      const pending2 = await t.run({ name: "nexus-test-2", private: true }, () => {});
      const rejected = await other.consumeApproval(pending2.approvalId, "reject");
      assert.equal(rejected.rejected, true);
      assert.equal(calls.length, 1, "rejected actions never execute");
    } finally {
      restore();
    }
  }),
);

test(
  "rejecting an already-gone confirmation succeeds without executing",
  withEnv({ ...clearConnectorEnvs(), NEXUS_ACCESS_KEY: null }, async () => {
    process.env.GITHUB_TOKEN = "gh-test";
    process.env.NEXUS_ACCESS_KEY = "reject-gone-test-key";
    const { calls, restore } = mockFetch((call) => {
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      // Unknown id (for example a card left over from an earlier session).
      const gone1 = await consumeApproval("00000000-0000-4000-8000-000000000000", "reject");
      assert.equal(gone1.rejected, true);
      assert.equal(gone1.alreadyGone, true);
      assert.match(gone1.summary, /nothing ran/);
      // Approve on the same unknown id still fails, with its own message.
      await assert.rejects(
        consumeApproval("00000000-0000-4000-8000-000000000000", "approve"),
        /earlier session/,
      );
      // Tampered token: reject is safe, approve names the invalid link.
      const other = await import("../src/lib/connectors.mjs?approval-instance=rejectgone");
      const t = registry("").find((x) => x.spec.function.name === "create_github_repo");
      const pending = await t.run({ name: "never-created", private: true }, () => {});
      const [payload, sig] = pending.approvalId.split(".");
      const forged = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      forged.args.name = "attacker-repo";
      const tampered = `${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${sig}`;
      const gone2 = await other.consumeApproval(tampered, "reject");
      assert.equal(gone2.alreadyGone, true);
      await assert.rejects(other.consumeApproval(tampered, "approve"), /confirmation link is invalid/);
      // Expired in-memory approval: reject is gone, approve says expired.
      const expired = createApproval({
        toolName: "x",
        target: "t",
        changes: [],
        argsHash: approvalHash("x", {}),
        execute: async () => {
          throw Error("must not run");
        },
        ttlMs: -1000,
      });
      const gone3 = await consumeApproval(expired.id, "reject");
      assert.equal(gone3.alreadyGone, true);
      assert.equal(calls.length, 0, "nothing may execute in any reject-gone path");
    } finally {
      restore();
    }
  }),
);

test(
  "oversized approval intents fall back to the in-memory store",
  withEnv(clearConnectorEnvs(), async () => {
    process.env.GITHUB_TOKEN = "gh-test";
    const chunk = "x".repeat(900000);
    const { calls, restore } = mockFetch((call) => {
      if (call.method === "GET" && call.url === "https://api.github.com/repos/octo/r")
        return jsonRes({ default_branch: "main" });
      if (call.method === "GET" && call.url.includes("/git/ref/heads/"))
        return jsonRes({ object: { sha: "abc" } });
      if (call.method === "GET" && call.url.includes("/contents/"))
        return jsonRes({ message: "Not Found" }, 404);
      if (call.method === "PUT" && call.url.includes("/contents/"))
        return jsonRes({ content: { html_url: "https://github.com/octo/r/blob/main/big.txt" } }, 201);
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      const t = registry("").find((x) => x.spec.function.name === "commit_to_github");
      const files = [1, 2, 3].map((i) => ({ name: `big${i}.txt`, content: chunk }));
      const pending = await t.run({ repo: "octo/r", message: "big", files }, () => {});
      assert.equal(pending.approval_required, true);
      assert.ok(
        !pending.approvalId.includes("."),
        "oversized intents must use the in-memory fallback",
      );
      const done = await consumeApproval(pending.approvalId, "approve");
      assert.equal(done.approved, true);
      assert.match(done.result.committed, /Committed 3 file/);
      assert.equal(calls.filter((c) => c.method === "PUT").length, 3);
    } finally {
      restore();
    }
  }),
);

test("approve endpoint executes a pending approval exactly once", async () => {
  const approval = createApproval({
    toolName: "create_github_repo",
    target: "GitHub repository octo/new-repo (public)",
    changes: ["Create repository octo/new-repo"],
    argsHash: approvalHash("create_github_repo", { name: "new-repo" }),
    execute: async () => ({ committed: "Created GitHub repo octo/new-repo", repo: "octo/new-repo" }),
  });
  const callApprove = async (payload) => {
    const req = Object.assign(
      Readable.from([Buffer.from(JSON.stringify(payload))]),
      {
        method: "POST",
        headers: { host: "localhost", "x-nexus": "1", "content-type": "application/json" },
      },
    );
    const res = {
      statusCode: 200,
      headers: {},
      destroyed: false,
      setHeader(k, v) {
        this.headers[k] = v;
      },
      status(n) {
        this.statusCode = n;
        return this;
      },
      json(v) {
        this.data = v;
        return this;
      },
      end(v) {
        this.data = v;
      },
    };
    await approveRoute(req, res);
    return res;
  };
  const ok = await callApprove({ id: approval.id, decision: "approve" });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.data.approved, true);
  assert.equal(ok.data.result.repo, "octo/new-repo");
  const reuse = await callApprove({ id: approval.id, decision: "approve" });
  assert.equal(reuse.statusCode, 422);
  assert.match(reuse.data.error, /earlier session/);
  assert.equal((await callApprove({ id: 123, decision: "approve" })).statusCode, 400);
  assert.equal((await callApprove({ id: "x", decision: "maybe" })).statusCode, 400);
});

// --- Real status probes -----------------------------------------------------------

test(
  "status distinguishes invalid token, missing setting and not configured",
  withEnv(clearConnectorEnvs(), async () => {
    const probed = [];
    const { restore } = mockFetch((call) => {
      probed.push(call.url);
      if (call.url === "https://api.github.com/user")
        return jsonRes({ message: "Bad credentials" }, 401);
      if (call.url === "https://sentry.io/api/0/organizations/")
        return jsonRes([{ slug: "someone-else" }]);
      throw Error("unexpected " + call.url);
    });
    try {
      process.env.GITHUB_TOKEN = "bad-token-unique-1";
      let status = await connectorsStatus();
      const byId = Object.fromEntries(status.connectors.map((c) => [c.id, c]));
      assert.equal(byId.github.status, "invalid_token");
      assert.equal(byId.github.configured, false);
      assert.equal(byId.vercel.status, "not_configured");
      assert.deepEqual(byId.vercel.missing, ["VERCEL_TOKEN"]);
      assert.ok(!JSON.stringify(status).includes("bad-token-unique-1"));

      process.env.NETLIFY_AUTH_TOKEN = "nt-unique-2";
      process.env.CLOUDFLARE_API_TOKEN = "cf-unique-3";
      status = await connectorsStatus();
      const byId2 = Object.fromEntries(status.connectors.map((c) => [c.id, c]));
      assert.equal(byId2.netlify.status, "missing_setting");
      assert.deepEqual(byId2.netlify.missing, ["NETLIFY_SITE_ID"]);
      assert.equal(byId2.cloudflare.status, "missing_setting");
      assert.deepEqual(byId2.cloudflare.missing, ["CLOUDFLARE_ZONE_ID"]);
      assert.match(byId2.cloudflare.env, /CLOUDFLARE_ZONE_ID/);
      assert.ok(!probed.some((u) => u.includes("netlify.com")), "missing setting must not probe");
      assert.ok(!probed.some((u) => u.includes("cloudflare")), "missing zone must not probe");

      process.env.SENTRY_AUTH_TOKEN = "se-unique-4";
      process.env.SENTRY_ORG = "acme-corp";
      status = await connectorsStatus();
      const sentry = status.connectors.find((c) => c.id === "sentry");
      assert.equal(sentry.status, "missing_setting");
      assert.match(sentry.detail, /not found/);
    } finally {
      restore();
    }
  }),
);

test(
  "status is unverified (not invalid) when the probe cannot reach the service",
  withEnv(clearConnectorEnvs(), async () => {
    process.env.VERCEL_TOKEN = "vc-unique-9";
    const { restore } = mockFetch(() => {
      throw Error("network down");
    });
    try {
      const status = await connectorsStatus();
      const vercel = status.connectors.find((c) => c.id === "vercel");
      assert.equal(vercel.status, "unverified");
      assert.equal(vercel.configured, false);
    } finally {
      restore();
    }
  }),
);

// --- Task 5: provider API shapes verified against current docs -------------------

test("deployFiles refuses protected and self Vercel project names", async () => {
  const prevProtected = process.env.NEXUS_VERCEL_PROTECTED_PROJECTS;
  const prevSelf = process.env.VERCEL_PROJECT_ID;
  delete process.env.NEXUS_VERCEL_PROTECTED_PROJECTS;
  delete process.env.VERCEL_PROJECT_ID;
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url.startsWith("https://api.vercel.com/v9/projects/"))
      return jsonRes({ error: { message: "not found" } }, 404);
    if (call.method === "POST")
      return jsonRes({ id: "d9", url: "n.vercel.app", readyState: "READY", readySubstate: "PROMOTED" }, 201);
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    await assert.rejects(
      deployFiles({
        token: "t",
        name: "nexus",
        files: [{ path: "index.html", content: Buffer.from("x") }],
        sleep: async () => {},
      }),
      /protected Vercel project/,
    );
    assert.equal(calls.length, 0, "protected name must not look anything up");
    process.env.NEXUS_VERCEL_PROTECTED_PROJECTS = "other-proj";
    const ok = await deployFiles({
      token: "t",
      name: "nexus",
      files: [{ path: "index.html", content: Buffer.from("x") }],
      sleep: async () => {},
    });
    assert.equal(ok.url, "https://n.vercel.app");
  } finally {
    restore();
    if (prevProtected == null) delete process.env.NEXUS_VERCEL_PROTECTED_PROJECTS;
    else process.env.NEXUS_VERCEL_PROTECTED_PROJECTS = prevProtected;
    if (prevSelf == null) delete process.env.VERCEL_PROJECT_ID;
    else process.env.VERCEL_PROJECT_ID = prevSelf;
  }
});

test("deployFiles refuses the Vercel project serving Nexus itself", async () => {
  const prevProtected = process.env.NEXUS_VERCEL_PROTECTED_PROJECTS;
  process.env.NEXUS_VERCEL_PROTECTED_PROJECTS = "";
  process.env.VERCEL_PROJECT_ID = "prj_self_1";
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "GET" && call.url.startsWith("https://api.vercel.com/v9/projects/"))
      return jsonRes({ id: "prj_self_1", name: "some-app" });
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    await assert.rejects(
      deployFiles({
        token: "t",
        name: "some-app",
        files: [{ path: "index.html", content: Buffer.from("x") }],
        sleep: async () => {},
      }),
      /serving this Nexus deployment/,
    );
    assert.equal(calls.filter((c) => c.method === "POST").length, 0);
  } finally {
    restore();
    if (prevProtected == null) delete process.env.NEXUS_VERCEL_PROTECTED_PROJECTS;
    else process.env.NEXUS_VERCEL_PROTECTED_PROJECTS = prevProtected;
    delete process.env.VERCEL_PROJECT_ID;
  }
});

test("deployToRender fails cleanly when the pre-deploy step fails", async () => {
  const { restore } = mockFetch((call) => {
    if (call.method === "POST") return jsonRes({ id: "dep-2", status: "created" }, 201);
    return jsonRes({ id: "dep-2", status: "pre_deploy_failed" });
  });
  try {
    await assert.rejects(
      deployToRender({ token: "rd", serviceId: "srv-1", pollIntervalMs: 1, timeoutMs: 5000, sleep: async () => {} }),
      /pre_deploy_failed/,
    );
  } finally {
    restore();
  }
});

test("deployToRender resolves the deploy id from the list when the trigger returns no body", async () => {
  const { restore } = mockFetch((call) => {
    if (call.method === "POST") return jsonRes(null, 202);
    if (call.method === "GET" && call.url === "https://api.render.com/v1/services/srv-1/deploys")
      return jsonRes([{ cursor: "c1", deploy: { id: "dep-7", status: "created" } }]);
    if (call.method === "GET" && call.url.endsWith("/deploys/dep-7"))
      return jsonRes({ id: "dep-7", status: "live" });
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    const result = await deployToRender({
      token: "rd",
      serviceId: "srv-1",
      pollIntervalMs: 1,
      timeoutMs: 5000,
      sleep: async () => {},
    });
    assert.equal(result.deployId, "dep-7");
    assert.equal(result.status, "live");
  } finally {
    restore();
  }
});

test("Supabase new-format keys are sent as apikey only, legacy JWTs as Bearer too", async () => {
  const { calls, restore } = mockFetch((call) => {
    if (call.method === "POST") return jsonRes([{ id: 1 }], 201);
    throw Error("unexpected " + call.method + " " + call.url);
  });
  try {
    await insertSupabaseRows({
      url: "https://proj.supabase.co",
      key: "sb_secret_newformat",
      table: "users",
      rows: [{ name: "B" }],
    });
    assert.equal(calls[0].headers.apikey, "sb_secret_newformat");
    assert.equal(calls[0].headers.Authorization, undefined);
    await insertSupabaseRows({
      url: "https://proj.supabase.co",
      key: "legacy-jwt-key",
      table: "users",
      rows: [{ name: "C" }],
    });
    assert.equal(calls[1].headers.Authorization, "Bearer legacy-jwt-key");
  } finally {
    restore();
  }
});

test("every connector def carries a token help link", () => {
  for (const def of connectorCatalog()) {
    assert.match(def.tokenUrl || "", /^https:\/\//, def.id);
  }
});

test("GitHub read expansion tools call the right endpoints", withEnv(
  clearConnectorEnvs(),
  async () => {
    process.env.GITHUB_TOKEN = "gh-test";
    const { calls, restore } = mockFetch((call) => {
      if (call.url === "https://api.github.com/repos/octo/r")
        return jsonRes({
          full_name: "octo/r",
          private: false,
          default_branch: "main",
          stargazers_count: 3,
          forks_count: 1,
          open_issues_count: 2,
          language: "JavaScript",
          description: "demo",
          html_url: "https://github.com/octo/r",
        });
      if (call.url.startsWith("https://api.github.com/repos/octo/r/branches"))
        return jsonRes([
          { name: "main", protected: true },
          { name: "dev", protected: false },
        ]);
      if (call.url.startsWith("https://api.github.com/repos/octo/r/contents/README.md"))
        return jsonRes({
          type: "file",
          encoding: "base64",
          content: Buffer.from("hello file").toString("base64"),
        });
      if (call.url.startsWith("https://api.github.com/repos/octo/r/commits"))
        return jsonRes([
          {
            sha: "abc1234deadbeef",
            commit: {
              message: "init\n\nbody",
              author: { name: "Octo", date: "2026-01-01T00:00:00Z" },
            },
            author: { login: "octo" },
          },
        ]);
      if (call.url.startsWith("https://api.github.com/search/repositories"))
        return jsonRes({
          total_count: 1,
          items: [
            {
              full_name: "octo/r",
              description: "demo",
              stargazers_count: 3,
              forks_count: 1,
              language: "JavaScript",
              html_url: "https://github.com/octo/r",
            },
          ],
        });
      if (call.url.startsWith("https://api.github.com/repos/octo/r/pulls"))
        return jsonRes([
          {
            number: 7,
            title: "Add thing",
            user: { login: "octo" },
            head: { ref: "feat" },
            base: { ref: "main" },
            html_url: "https://github.com/octo/r/pull/7",
          },
        ]);
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      const reg = registry("");
      const run = (name, args) =>
        reg.find((x) => x.spec.function.name === name).run(args, () => {});
      const repo = await run("get_github_repo", { repo: "octo/r" });
      assert.equal(repo.repo, "octo/r");
      assert.equal(repo.stars, 3);
      const branches = await run("list_github_branches", { repo: "octo/r" });
      assert.deepEqual(
        branches.branches.map((b) => b.name),
        ["main", "dev"],
      );
      assert.equal(branches.branches[0].protected, true);
      const file = await run("get_github_file", {
        repo: "octo/r",
        path: "README.md",
      });
      assert.equal(file.content, "hello file");
      const commits = await run("list_github_commits", { repo: "octo/r" });
      assert.equal(commits.commits[0].message, "init");
      const search = await run("search_github_repositories", {
        query: "octo",
      });
      assert.equal(search.repositories[0].repo, "octo/r");
      const pulls = await run("list_github_pull_requests", { repo: "octo/r" });
      assert.equal(pulls.pullRequests[0].number, 7);
      assert.equal(pulls.pullRequests[0].head, "feat");
    } finally {
      restore();
    }
  },
));

test("GitHub issue and fork writes gate until approval is consumed", withEnv(
  clearConnectorEnvs(),
  async () => {
    process.env.GITHUB_TOKEN = "gh-test";
    const { calls, restore } = mockFetch((call) => {
      if (
        call.method === "POST" &&
        call.url === "https://api.github.com/repos/octo/r/issues"
      )
        return jsonRes(
          {
            number: 42,
            title: call.body.title,
            html_url: "https://github.com/octo/r/issues/42",
          },
          201,
        );
      if (
        call.method === "POST" &&
        call.url === "https://api.github.com/repos/octo/r/forks"
      )
        return jsonRes(
          { full_name: "me/r", html_url: "https://github.com/me/r" },
          202,
        );
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      const reg = registry("");
      const find = (name) =>
        reg.find((x) => x.spec.function.name === name);
      const emitted = [];
      const pendingIssue = await find("create_github_issue").run(
        { repo: "octo/r", title: "Bug report" },
        (e) => emitted.push(e),
      );
      assert.equal(pendingIssue.approval_required, true);
      assert.equal(emitted[0].approval_required.connector, "github");
      assert.equal(emitted[0].approval_required.autoApprovable, true);
      assert.equal(calls.length, 0, "issue must not be created before approval");
      const doneIssue = await consumeApproval(pendingIssue.approvalId, "approve");
      assert.equal(doneIssue.result.issue, 42);
      const pendingFork = await find("fork_github_repo").run(
        { repo: "octo/r" },
        () => {},
      );
      assert.equal(pendingFork.approval_required, true);
      const doneFork = await consumeApproval(pendingFork.approvalId, "approve");
      assert.equal(doneFork.result.fork, "me/r");
    } finally {
      restore();
    }
  },
));

const BATCH234_TOOLS = [
  "list_github_releases",
  "list_vercel_projects",
  "list_vercel_deployments",
  "get_vercel_deployment",
  "list_netlify_sites",
  "list_netlify_deploys",
  "list_render_services",
  "list_render_deploys",
  "get_gitlab_project",
  "list_gitlab_issues",
  "hf_get_repo_info",
  "supabase_list_tables",
  "supabase_list_storage_buckets",
  "neon_list_tables",
  "sentry_get_issue",
  "cloudflare_list_zones",
  "regex_test",
];

test(
  "Batch 2-4 tools register only when their connector is configured",
  withEnv(clearConnectorEnvs(), async () => {
    const off = registry("").map((t) => t.spec.function.name);
    for (const name of BATCH234_TOOLS.filter((n) => n !== "regex_test"))
      assert.equal(off.includes(name), false, name + " must be off without env");
    assert.equal(off.includes("regex_test"), true, "regex_test is always on");
    setAllConnectorEnvs();
    const on = registry("").map((t) => t.spec.function.name);
    for (const name of BATCH234_TOOLS)
      assert.equal(on.includes(name), true, name + " must register with env");
    const diag = toolDiagnostics();
    for (const name of BATCH234_TOOLS)
      assert.equal(diag.disabled[name], undefined, name + " enabled in diagnostics");
  }),
);

test(
  "Batch 2-4 read tools map provider responses (mocked endpoints)",
  withEnv(clearConnectorEnvs(), async () => {
    setAllConnectorEnvs();
    const { calls, restore } = mockFetch((call) => {
      const u = call.url;
      if (u.startsWith("https://api.github.com/repos/octo/r/releases"))
        return jsonRes([
          {
            tag_name: "v1.2.0",
            name: "Release 1.2",
            draft: false,
            prerelease: false,
            published_at: "2026-01-02T00:00:00Z",
            html_url: "https://github.com/octo/r/releases/tag/v1.2.0",
          },
        ]);
      if (u.startsWith("https://api.vercel.com/v9/projects"))
        return jsonRes({
          projects: [
            {
              id: "prj_1",
              name: "site",
              framework: "nextjs",
              targets: { production: { url: "site.vercel.app" } },
              updatedAt: 123,
            },
          ],
        });
      if (u.startsWith("https://api.vercel.com/v6/deployments"))
        return jsonRes({
          deployments: [
            {
              uid: "dpl_1",
              name: "site",
              url: "site-abc.vercel.app",
              readyState: "READY",
              target: "production",
              createdAt: 456,
            },
          ],
        });
      if (u.startsWith("https://api.vercel.com/v13/deployments/dpl_1"))
        return jsonRes({
          id: "dpl_1",
          name: "site",
          url: "site-abc.vercel.app",
          readyState: "READY",
          readySubstate: "PROMOTED",
          target: "production",
          createdAt: 456,
        });
      if (u.startsWith("https://api.netlify.com/api/v1/sites?"))
        return jsonRes([
          { id: "site-123", name: "mysite", ssl_url: "https://mysite.netlify.app", updated_at: "2026-01-01T00:00:00Z" },
        ]);
      if (u.includes("/sites/site-123/deploys"))
        return jsonRes([
          { id: "dep-1", state: "ready", ssl_url: "https://mysite.netlify.app", created_at: "2026-01-01T00:00:00Z" },
        ]);
      if (u.startsWith("https://api.render.com/v1/services?"))
        return jsonRes([
          { cursor: "c1", service: { id: "srv-123", name: "api", type: "web_service", suspended: false, serviceDetails: { url: "https://api.onrender.com" } } },
        ]);
      if (u.includes("/services/srv-123/deploys"))
        return jsonRes([
          { cursor: "c1", deploy: { id: "dep-r1", status: "live", createdAt: "2026-01-01T00:00:00Z", finishedAt: "2026-01-01T00:02:00Z", trigger: "manual" } },
        ]);
      if (u.startsWith("https://gitlab.com/api/v4/projects/group%2Frepo/issues"))
        return jsonRes([
          { iid: 3, title: "Fix login", state: "opened", labels: ["bug"], web_url: "https://gitlab.com/group/repo/-/issues/3" },
        ]);
      if (u.startsWith("https://gitlab.com/api/v4/projects/group%2Frepo"))
        return jsonRes({
          path_with_namespace: "group/repo",
          name: "Repo",
          visibility: "private",
          default_branch: "main",
          description: "demo",
          star_count: 2,
          forks_count: 1,
          web_url: "https://gitlab.com/group/repo",
        });
      if (u.startsWith("https://huggingface.co/api/models/octo/model-x"))
        return jsonRes({
          id: "octo/model-x",
          author: "octo",
          private: false,
          downloads: 42,
          likes: 7,
          lastModified: "2026-01-01T00:00:00Z",
          pipeline_tag: "text-generation",
          tags: ["nlp"],
        });
      if (u === "https://proj.supabase.co/rest/v1/")
        return jsonRes({
          paths: {
            "/users": {},
            "/posts": {},
            "/rpc/get_posts": {},
            "/": {},
          },
        });
      if (u === "https://proj.supabase.co/storage/v1/bucket")
        return jsonRes([{ id: "avatars", name: "avatars", public: true }]);
      if (u.includes("/shortids/NEXUS-1/"))
        return jsonRes({ groupId: "999" });
      if (u.includes("/organizations/acme/issues/999/"))
        return jsonRes({
          id: "999",
          shortId: "NEXUS-1",
          title: "Boom on login",
          level: "error",
          status: "unresolved",
          count: "12",
          firstSeen: "2026-01-01T00:00:00Z",
          lastSeen: "2026-01-02T00:00:00Z",
          culprit: "login.js in handleLogin",
          project: { slug: "nexus" },
          permalink: "https://acme.sentry.io/issues/999/",
        });
      if (u.startsWith("https://api.cloudflare.com/client/v4/zones"))
        return jsonRes({
          success: true,
          result: [
            { id: "zone-1", name: "example.com", status: "active", plan: { name: "Free Website" } },
          ],
        });
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      const reg = registry("");
      const run = (name, args) =>
        reg.find((x) => x.spec.function.name === name).run(args, () => {});

      const rel = await run("list_github_releases", { repo: "octo/r" });
      assert.equal(rel.releases[0].tag, "v1.2.0");
      assert.equal(rel.repo, "octo/r");

      const vproj = await run("list_vercel_projects", {});
      assert.equal(vproj.projects[0].name, "site");
      assert.equal(vproj.projects[0].url, "https://site.vercel.app");

      const vdep = await run("list_vercel_deployments", {});
      assert.equal(vdep.deployments[0].id, "dpl_1");
      assert.equal(vdep.deployments[0].state, "READY");

      const vone = await run("get_vercel_deployment", { id: "dpl_1" });
      assert.equal(vone.deployment.state, "READY");
      assert.equal(vone.deployment.url, "https://site-abc.vercel.app");

      const nsites = await run("list_netlify_sites", {});
      assert.equal(nsites.sites[0].id, "site-123");
      const ndep = await run("list_netlify_deploys", {});
      assert.equal(ndep.deploys[0].state, "ready");

      const rsvc = await run("list_render_services", {});
      assert.equal(rsvc.services[0].id, "srv-123");
      const rdep = await run("list_render_deploys", {});
      assert.equal(rdep.deploys[0].status, "live");

      const glp = await run("get_gitlab_project", { project: "group/repo" });
      assert.equal(glp.project.path, "group/repo");
      assert.equal(glp.project.defaultBranch, "main");
      const gli = await run("list_gitlab_issues", { project: "group/repo" });
      assert.equal(gli.issues[0].iid, 3);
      assert.deepEqual(gli.issues[0].labels, ["bug"]);

      const hf = await run("hf_get_repo_info", { id: "octo/model-x" });
      assert.equal(hf.repo.downloads, 42);
      assert.equal(hf.repo.pipelineTag, "text-generation");

      const sbt = await run("supabase_list_tables", {});
      assert.deepEqual(sbt.tables, ["posts", "users"]);
      const sbb = await run("supabase_list_storage_buckets", {});
      assert.equal(sbb.buckets[0].public, true);

      const se = await run("sentry_get_issue", { issueId: "NEXUS-1" });
      assert.equal(se.issue.id, "999");
      assert.equal(se.issue.project, "nexus");

      const cfz = await run("cloudflare_list_zones", {});
      assert.equal(cfz.zones[0].name, "example.com");
      assert.equal(cfz.zones[0].plan, "Free Website");

      const rx = await run("regex_test", {
        pattern: "a\\d+",
        text: "x a12 y a3",
        flags: "gi",
      });
      assert.deepEqual(rx.matches, [
        { match: "a12", index: 2 },
        { match: "a3", index: 8 },
      ]);
      assert.ok(calls.length >= 14);
    } finally {
      restore();
    }
  }),
);

test(
  "dedicated NEXUS_APPROVAL_SECRET signs approvals independently of the access key",
  withEnv(
    { ...clearConnectorEnvs(), NEXUS_ACCESS_KEY: null, NEXUS_APPROVAL_SECRET: null },
    async () => {
      process.env.GITHUB_TOKEN = "gh-test";
      process.env.NEXUS_ACCESS_KEY = "access-key-one";
      process.env.NEXUS_APPROVAL_SECRET = "dedicated-approval-secret";
      const { calls, restore } = mockFetch((call) => {
        if (call.method === "POST" && call.url === "https://api.github.com/user/repos")
          return jsonRes({ full_name: "octo/nexus-test-9", html_url: "https://github.com/octo/nexus-test-9", default_branch: "main" }, 201);
        throw Error("unexpected " + call.method + " " + call.url);
      });
      try {
        const t = registry("").find((x) => x.spec.function.name === "create_github_repo");
        const pending = await t.run({ name: "nexus-test-9", private: true }, () => {});
        assert.equal(pending.approval_required, true);
        // Same dedicated secret (access key rotated away) still verifies.
        process.env.NEXUS_ACCESS_KEY = "access-key-two-rotated";
        const done = await consumeApproval(pending.approvalId, "approve");
        assert.equal(done.result.repo, "octo/nexus-test-9");
        assert.equal(calls.length, 1);
        // A token signed under a different dedicated secret must not verify.
        const pending2 = await t.run({ name: "nexus-test-9", private: true }, () => {});
        process.env.NEXUS_APPROVAL_SECRET = "some-other-secret";
        await assert.rejects(consumeApproval(pending2.approvalId, "approve"), /confirmation link is invalid/);
        assert.equal(calls.length, 1, "foreign-signed approvals never execute");
      } finally {
        restore();
      }
    },
  ),
);

const { connectorTokensFromRequest, requestContextFromRequest } =
  await import("../src/lib/request-tokens.mjs");
const { runWithRequestContext } = await import(
  "../src/lib/request-context.mjs"
);
const pasteHeader = (obj) => ({
  headers: {
    "x-nexus-connector-tokens": Buffer.from(JSON.stringify(obj)).toString(
      "base64url",
    ),
  },
});

test("pasted-token header parsing is strict and fail-silent", () => {
  assert.deepEqual(
    connectorTokensFromRequest(
      pasteHeader({ vercel: "tok", neon: "postgres://u:p@h/db", github: "nope", bogus: "x" }),
    ),
    { vercel: "tok", neon: "postgres://u:p@h/db" },
    "unknown and github ids are dropped",
  );
  assert.deepEqual(
    connectorTokensFromRequest(pasteHeader({ vercel: "has space" })),
    {},
    "whitespace-bearing values are dropped",
  );
  assert.deepEqual(
    connectorTokensFromRequest(pasteHeader({ vercel: 42, render: null })),
    {},
    "non-string values are dropped",
  );
  assert.deepEqual(connectorTokensFromRequest({ headers: {} }), {});
  assert.deepEqual(
    connectorTokensFromRequest({
      headers: { "x-nexus-connector-tokens": "!!!not-base64-json!!!" },
    }),
    {},
  );
  assert.deepEqual(
    connectorTokensFromRequest(
      pasteHeader({ vercel: "x".repeat(2000) }),
    ),
    {},
    "oversized values are dropped",
  );
});

test(
  "pasted tokens register connector tools without env, request token beats env",
  withEnv(clearConnectorEnvs(), async () => {
    const names = (ctx) =>
      runWithRequestContext(ctx, () =>
        registry("").map((t) => t.spec.function.name),
      );
    const off = names({});
    assert.equal(off.includes("deploy_to_vercel"), false);
    const ctx = requestContextFromRequest(
      pasteHeader({
        vercel: "pasted-vercel",
        netlify: "pasted-netlify",
        neon: "postgres://u:p@ep-foo.aws.neon.tech/db?sslmode=require",
        supabaseUrl: "https://proj.supabase.co",
        supabaseKey: "pasted-sb-key",
      }),
      "",
    );
    const on = names(ctx);
    for (const n of [
      "deploy_to_vercel",
      "list_vercel_projects",
      "deploy_to_netlify",
      "list_netlify_sites",
      "neon_sql",
      "neon_list_tables",
      "supabase_query",
      "supabase_list_tables",
    ])
      assert.equal(on.includes(n), true, n + " registers from pasted token");
    assert.equal(on.includes("list_gitlab_projects"), false);
    // Env fallback still applies underneath a pasted token.
    process.env.VERCEL_TOKEN = "env-vercel";
    const { vercelToken, neonConnectionString } = await import(
      "../src/lib/connectors.mjs"
    );
    assert.equal(
      runWithRequestContext(ctx, () => vercelToken()),
      "pasted-vercel",
      "pasted token wins over env",
    );
    assert.equal(
      runWithRequestContext({}, () => vercelToken()),
      "env-vercel",
      "env used when nothing pasted",
    );
    assert.equal(
      runWithRequestContext(ctx, () => neonConnectionString()),
      "postgres://u:p@ep-foo.aws.neon.tech/db?sslmode=require",
    );
  }),
);

test(
  "pasted Vercel token actually calls the Vercel API (status probe path)",
  withEnv(clearConnectorEnvs(), async () => {
    const { calls, restore } = mockFetch((call) => {
      if (call.url.startsWith("https://api.vercel.com/v2/user"))
        return jsonRes({ user: { username: "octo" } });
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      const ctx = requestContextFromRequest(
        pasteHeader({ vercel: "pasted-vc-token" }),
        "",
      );
      const out = await runWithRequestContext(ctx, async () => {
        const status = await connectorsStatus();
        return status.connectors.find((c) => c.id === "vercel");
      });
      assert.equal(out.status, "connected");
      assert.equal(calls.length, 1);
      assert.equal(calls[0].headers.Authorization, "Bearer pasted-vc-token");
    } finally {
      restore();
    }
  }),
);

test("list limits are clamped instead of failing the tool call", async () => {
  const { calls, restore } = mockFetch(() =>
    jsonRes({ projects: [{ id: "p1", name: "demo" }] }),
  );
  try {
    // Model asking for 100 used to throw "Limit must be between 1 and
    // 50" (seen live); it must clamp to 50 and succeed.
    const over = await listVercelProjects({ token: "t", limit: 100 });
    assert.equal(over.projects.length, 1);
    assert.match(calls.at(-1).url, /limit=50(\b|&)/);
    await listVercelProjects({ token: "t", limit: 0 });
    assert.match(calls.at(-1).url, /limit=20(\b|&)/);
    await listVercelProjects({ token: "t", limit: "abc" });
    assert.match(calls.at(-1).url, /limit=20(\b|&)/);
    await listVercelProjects({ token: "t", limit: 7.9 });
    assert.match(calls.at(-1).url, /limit=7(\b|&)/);
    await listVercelProjects({ token: "t" });
    assert.match(calls.at(-1).url, /limit=20(\b|&)/);
  } finally {
    restore();
  }
});

// A token in exactly the shape createTokenApproval() mints, so the consumer can
// be driven without a live GitHub.
function mintApprovalToken(overrides = {}) {
  const key = createHash("sha256")
    .update(`nexus-approval-v1:${process.env.NEXUS_ACCESS_KEY}`)
    .digest();
  const intent = {
    v: 1,
    jti: randomUUID(),
    tool: "create_github_repo",
    args: { name: "replay-proof" },
    files: [],
    target: "octo/replay-proof",
    changes: ["create repository octo/replay-proof"],
    argsHash: "0123456789ab",
    exp: Date.now() + 5 * 60 * 1000,
    ...overrides,
  };
  const payload = Buffer.from(JSON.stringify(intent), "utf8").toString("base64url");
  const sig = createHmac("sha256", key).update(payload).digest("base64url");
  return { token: `${payload}.${sig}`, jti: intent.jti };
}

test("a signed confirmation is single-use even for reject, and says so", async () => {
  process.env.NEXUS_ACCESS_KEY ||= "test-access-key";
  const { token } = mintApprovalToken();
  const first = await consumeApproval(token, "reject");
  assert.equal(first.rejected, true);
  assert.equal(first.alreadyGone, undefined, "the first reject really rejected");
  const again = await consumeApproval(token, "reject");
  assert.equal(again.alreadyGone, true, "the same token cannot be consumed twice");
});

test("replay claims are durable when a database exists, with a stated fallback", () => {
  const src = fs.readFileSync("src/lib/connectors.mjs", "utf8");
  const db = fs.readFileSync("src/lib/db.mjs", "utf8");
  assert.match(src, /async function claimApprovalUse\(jti\)/);
  assert.match(src, /INSERT INTO nexus_approval_uses \(jti\) VALUES \(\$1\)/);
  assert.match(src, /ON CONFLICT \(jti\) DO NOTHING/);
  assert.match(src, /degrade/);
  // the durable claim is checked before anything executes
  const claim = src.indexOf('claimApprovalUse(intent.jti)');
  const execute = src.indexOf("await WRITE_EXECUTORS[intent.tool]");
  assert.ok(claim > 0 && claim < execute, "the claim must precede execution");
  assert.match(db, /CREATE TABLE IF NOT EXISTS nexus_approval_uses \(/);
  assert.match(db, /jti text PRIMARY KEY/);
});

test("an unreachable database still refuses the replay", async () => {
  process.env.NEXUS_ACCESS_KEY ||= "test-access-key";
  const saved = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgres://nexus:nexus@127.0.0.1:1/nexus?connect_timeout=2";
  try {
    const { token } = mintApprovalToken();
    assert.equal((await consumeApproval(token, "reject")).rejected, true);
    assert.equal((await consumeApproval(token, "reject")).alreadyGone, true);
  } finally {
    if (saved == null) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  }
});
