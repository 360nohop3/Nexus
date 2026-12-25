import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { connectorTools, connectorsStatus } from "../src/lib/connectors.mjs";
import { runWithRequestContext } from "../src/lib/request-context.mjs";
import {
  createOAuthState,
  decryptSecret,
  encryptSecret,
  GITHUB_TOKEN_COOKIE,
  OAUTH_STATE_COOKIE,
  requestGithubTokenFromRequest,
  requestOrigin,
  SESSION_COOKIE,
  sessionSecretReady,
  sessionSecretRequired,
  verifyOAuthState,
} from "../src/lib/github-oauth.mjs";
import connectRoute from "../src/pages/api/connectors/github/connect.js";
import callbackRoute from "../src/pages/api/connectors/github/callback.js";
import disconnectRoute from "../src/pages/api/connectors/github/disconnect.js";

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
        typeof opts.body === "string" ? JSON.parse(opts.body) : opts.body ?? null,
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
      for (const k of Object.keys(values)) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  };
}

function mockReq({ method = "POST", body = null, headers = {}, query = {} } = {}) {
  const chunks =
    body == null
      ? []
      : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))];
  return Object.assign(Readable.from(chunks), {
    method,
    headers: { host: "localhost", "x-nexus": "1", ...headers },
    query,
  });
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    data: undefined,
    redirectTo: null,
    setHeader(k, v) {
      this.headers[String(k).toLowerCase()] = v;
    },
    getHeader(k) {
      return this.headers[String(k).toLowerCase()];
    },
    status(n) {
      this.statusCode = n;
      return this;
    },
    json(v) {
      this.data = v;
      return this;
    },
    redirect(a, b) {
      this.statusCode = typeof a === "number" ? a : 302;
      this.redirectTo = typeof a === "number" ? b : a;
      return this;
    },
  };
}

function cookieHeader(res, name) {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list.find((c) => String(c).startsWith(`${name}=`)) || "";
}
function cookieValue(res, name) {
  const header = cookieHeader(res, name);
  const value = header.slice(name.length + 1).split(";")[0];
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const OAUTH_ON = {
  GITHUB_OAUTH_CLIENT_ID: "cid123",
  GITHUB_OAUTH_CLIENT_SECRET: "secret123",
  NEXUS_SESSION_SECRET: "test-session-secret",
  NEXUS_ACCESS_KEY: null,
  GITHUB_TOKEN: null,
  NEXUS_GITHUB_TOKEN: null,
};

test("cookie encryption round-trips and rejects tampering or wrong secrets", withEnv(
  { NEXUS_SESSION_SECRET: "secret-a", NEXUS_ACCESS_KEY: null },
  async () => {
    const encrypted = encryptSecret("gho_test_token");
    assert.ok(!encrypted.includes("gho_test_token"));
    assert.equal(decryptSecret(encrypted), "gho_test_token");
    assert.equal(decryptSecret(encrypted.slice(0, -2) + "xx"), "");
    assert.equal(decryptSecret("not-a-token"), "");
    assert.equal(decryptSecret(""), "");
    process.env.NEXUS_SESSION_SECRET = "secret-b";
    assert.equal(decryptSecret(encrypted), "", "wrong secret must not decrypt");
  },
));

test("OAuth state is session-bound, signed, and expiring", withEnv(
  { NEXUS_SESSION_SECRET: "state-secret", NEXUS_ACCESS_KEY: null },
  async () => {
    const sid = "a".repeat(48);
    const state = createOAuthState(sid);
    assert.equal(verifyOAuthState(state, sid), true);
    assert.equal(verifyOAuthState(state, "b".repeat(48)), false);
    const [payload] = state.split(".");
    const forged = `${payload}.${"A".repeat(43)}`;
    assert.equal(verifyOAuthState(forged, sid), false);
    assert.equal(verifyOAuthState("garbage", sid), false);
    assert.equal(verifyOAuthState(state, ""), false);
  },
));

test("connect route refuses when OAuth is not configured", withEnv(
  {
    GITHUB_OAUTH_CLIENT_ID: null,
    GITHUB_OAUTH_CLIENT_SECRET: null,
    NEXUS_ACCESS_KEY: null,
    NEXUS_SESSION_SECRET: "s3cr3t",
  },
  async () => {
    const res = mockRes();
    await connectRoute(mockReq({ body: {} }), res);
    assert.equal(res.statusCode, 503);
    assert.match(res.data.error, /GITHUB_OAUTH_CLIENT_ID/);
  },
));

test(
  "connect -> callback stores only an encrypted token cookie",
  withEnv(OAUTH_ON, async () => {
    const { restore } = mockFetch((call) => {
      if (
        call.method === "POST" &&
        call.url === "https://github.com/login/oauth/access_token"
      ) {
        assert.equal(call.body.client_secret, "secret123");
        assert.equal(call.body.code, "code-123");
        assert.equal(
          call.body.redirect_uri,
          "http://localhost/api/connectors/github/callback",
        );
        return jsonRes({ access_token: "gho_test_token", scope: "repo read:user" });
      }
      throw Error("unexpected " + call.method + " " + call.url);
    });
    try {
      const connRes = mockRes();
      await connectRoute(mockReq({ body: {} }), connRes);
      assert.equal(connRes.statusCode, 200);
      const url = new URL(connRes.data.url);
      assert.equal(url.hostname, "github.com");
      assert.equal(url.pathname, "/login/oauth/authorize");
      assert.equal(url.searchParams.get("client_id"), "cid123");
      assert.match(url.searchParams.get("scope"), /repo/);
      const sid = cookieValue(connRes, SESSION_COOKIE);
      const state = url.searchParams.get("state");
      assert.ok(sid.length >= 32);
      assert.equal(cookieValue(connRes, OAUTH_STATE_COOKIE), state);
      assert.match(cookieHeader(connRes, SESSION_COOKIE), /HttpOnly/);

      const cbRes = mockRes();
      await callbackRoute(
        mockReq({
          method: "GET",
          headers: {
            cookie: `${SESSION_COOKIE}=${sid}; ${OAUTH_STATE_COOKIE}=${state}`,
          },
          query: { code: "code-123", state },
        }),
        cbRes,
      );
      assert.equal(cbRes.redirectTo, "/?github=connected");
      const ghValue = cookieValue(cbRes, GITHUB_TOKEN_COOKIE);
      assert.ok(ghValue, "token cookie must be set");
      assert.ok(
        !ghValue.includes("gho_test_token"),
        "token cookie must be encrypted, never plaintext",
      );
      assert.equal(decryptSecret(ghValue), "gho_test_token");
      // A later request resolves the same token from the cookie.
      const laterReq = {
        headers: {
          cookie: `${GITHUB_TOKEN_COOKIE}=${encodeURIComponent(ghValue)}`,
        },
      };
      assert.equal(requestGithubTokenFromRequest(laterReq), "gho_test_token");
    } finally {
      restore();
    }
  }),
);

test(
  "callback rejects bad state without calling GitHub",
  withEnv(OAUTH_ON, async () => {
    const { calls, restore } = mockFetch(() => {
      throw Error("GitHub must not be called for a forged callback");
    });
    try {
      const res = mockRes();
      await callbackRoute(
        mockReq({
          method: "GET",
          headers: {
            cookie: `${SESSION_COOKIE}=${"a".repeat(48)}; ${OAUTH_STATE_COOKIE}=whatever`,
          },
          query: { code: "code-123", state: "forged-state" },
        }),
        res,
      );
      assert.equal(res.redirectTo, "/?github=error");
      assert.equal(calls.length, 0);
      assert.equal(cookieHeader(res, GITHUB_TOKEN_COOKIE), "");
    } finally {
      restore();
    }
  }),
);

test(
  "disconnect clears the token cookie",
  withEnv(OAUTH_ON, async () => {
    const res = mockRes();
    await disconnectRoute(
      mockReq({
        body: {},
        headers: { cookie: `${GITHUB_TOKEN_COOKIE}=encrypted-value` },
      }),
      res,
    );
    assert.equal(res.data.disconnected, true);
    assert.match(cookieHeader(res, GITHUB_TOKEN_COOKIE), /Max-Age=0/);
  }),
);

test(
  "request context enables GitHub tools and oauth status without env token",
  withEnv(
    {
      GITHUB_TOKEN: null,
      NEXUS_GITHUB_TOKEN: null,
      GITHUB_OAUTH_CLIENT_ID: "cid123",
      GITHUB_OAUTH_CLIENT_SECRET: "secret123",
    },
    async () => {
      const plain = connectorTools().map((t) => t.spec.function.name);
      assert.ok(!plain.includes("create_github_repo"));
      const { restore } = mockFetch((call) => {
        if (call.url === "https://api.github.com/user") {
          assert.equal(call.headers.Authorization, "Bearer ctx-token");
          return jsonRes({ login: "octo" });
        }
        throw Error("unexpected " + call.method + " " + call.url);
      });
      try {
        await runWithRequestContext({ githubToken: "ctx-token" }, async () => {
          const names = connectorTools().map((t) => t.spec.function.name);
          assert.ok(names.includes("create_github_repo"));
          assert.ok(names.includes("commit_to_github"));
          const status = await connectorsStatus();
          const gh = status.connectors.find((c) => c.id === "github");
          assert.equal(gh.via, "oauth");
          assert.equal(gh.oauthConnect, true);
          assert.equal(gh.status, "connected");
          assert.match(gh.detail, /octo/);
          assert.equal(status.github.login, "octo");
          assert.equal(status.github.via, "oauth");
        });
      } finally {
        restore();
      }
    },
  ),
);

test(
  "env token still reports via=env when no visitor token is connected",
  withEnv(
    {
      GITHUB_TOKEN: "env-token",
      NEXUS_GITHUB_TOKEN: null,
      GITHUB_OAUTH_CLIENT_ID: "cid123",
      GITHUB_OAUTH_CLIENT_SECRET: "secret123",
    },
    async () => {
      const { restore } = mockFetch((call) => {
        if (call.url === "https://api.github.com/user")
          return jsonRes({ login: "owner" });
        throw Error("unexpected " + call.method + " " + call.url);
      });
      try {
        const status = await connectorsStatus();
        const gh = status.connectors.find((c) => c.id === "github");
        assert.equal(gh.via, "env");
        assert.equal(gh.oauthConnect, true);
        assert.equal(status.github.login, "owner");
      } finally {
        restore();
      }
    },
  ),
);

test("requestOrigin normalizes forwarded proto/host for exact redirect matching", () => {
  assert.equal(
    requestOrigin({
      headers: {
        "x-forwarded-proto": "HTTPS, https",
        "x-forwarded-host": "EXAMPLE.vercel.app:443, internal.local",
      },
    }),
    "https://example.vercel.app",
  );
  assert.equal(
    requestOrigin({ headers: { host: "Example.com.:443" }, socket: { encrypted: true } }),
    "https://example.com",
  );
  assert.equal(
    requestOrigin({ headers: { host: "localhost:3000" } }),
    "http://localhost:3000",
  );
});

test(
  "fail-closed session secret: required-but-unset refuses crypto and connect",
  withEnv(
    {
      NEXUS_SESSION_SECRET: null,
      NEXUS_REQUIRE_SESSION_SECRET: "1",
      NEXUS_ACCESS_KEY: null,
      GITHUB_OAUTH_CLIENT_ID: "cid",
      GITHUB_OAUTH_CLIENT_SECRET: "csecret",
    },
    async () => {
      assert.equal(sessionSecretRequired(), true);
      assert.equal(sessionSecretReady(), false);
      assert.throws(() => encryptSecret("gho_x"), /NEXUS_SESSION_SECRET is required/);
      assert.equal(decryptSecret("v1.whatever.whatever.whatever"), "");
      const res = mockRes();
      await connectRoute(mockReq({ body: {} }), res);
      assert.equal(res.statusCode, 503);
      assert.match(res.data.error, /NEXUS_SESSION_SECRET/);
      // Setting the dedicated secret restores service immediately.
      process.env.NEXUS_SESSION_SECRET = "now-set-secret";
      assert.equal(sessionSecretReady(), true);
      assert.equal(decryptSecret(encryptSecret("gho_x")), "gho_x");
    },
  ),
);

test(
  "session secret not required by default: access-key derivation still works",
  withEnv(
    {
      NEXUS_SESSION_SECRET: null,
      NEXUS_REQUIRE_SESSION_SECRET: null,
      NEXUS_ACCESS_KEY: "plain-access-key",
    },
    async () => {
      assert.equal(sessionSecretRequired(), false);
      assert.equal(sessionSecretReady(), true);
      assert.equal(decryptSecret(encryptSecret("gho_y")), "gho_y");
    },
  ),
);
