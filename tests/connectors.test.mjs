import test from "node:test";
import assert from "node:assert/strict";
import {
  commitFiles,
  createGitHubRepo,
  deployFiles,
  parseRepo,
  resolveConnectorFiles,
  connectorsStatus,
} from "../src/lib/connectors.mjs";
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
      body: opts.body ? JSON.parse(opts.body) : null,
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

test("deployFiles creates a deployment and polls until READY", async () => {
  let polls = 0;
  const { calls, restore } = mockFetch((call) => {
    if (call.url.startsWith("https://api.vercel.com/v12/now/deployments"))
      return jsonRes({ id: "d1", url: "mysite.vercel.app", readyState: "BUILDING" }, 201);
    if (call.url.startsWith("https://api.vercel.com/v13/deployments/d1")) {
      polls++;
      return jsonRes(
        polls === 1
          ? { readyState: "BUILDING" }
          : { readyState: "READY", url: "mysite.vercel.app" },
      );
    }
    throw Error("unexpected " + call.url);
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
    const created = calls[0];
    assert.equal(created.body.target, "production");
    assert.equal(created.body.name, "my-site");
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
    if (call.url.startsWith("https://api.vercel.com/v12/now/deployments"))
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
