import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import {
  consumeApproval,
  setApprovalUseStore,
} from "../src/lib/connectors.mjs";

// A confirmation must leave a durable mark *before* the write it authorises
// runs. With a database configured, that mark is the database's; if it cannot
// be written the action must not run, or a replay on another instance (or after
// a deploy) would execute the same commit twice.
process.env.NEXUS_ACCESS_KEY ||= "test-access-key";
for (const k of ["DATABASE_URL", "NEON_CONNECTION_STRING"]) delete process.env[k];

const jsonRes = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

function mockFetch(handler) {
  const calls = [];
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || "GET" });
    return handler({ url: String(url), method: opts.method || "GET" });
  };
  return { calls, restore: () => (globalThis.fetch = prev) };
}

// exactly what createTokenApproval() mints, so the consumer can be driven
function mintApprovalToken(overrides = {}) {
  const key = createHash("sha256")
    .update(`nexus-approval-v1:${process.env.NEXUS_ACCESS_KEY}`)
    .digest();
  const intent = {
    v: 1,
    jti: randomUUID(),
    tool: "create_github_repo",
    args: { name: "recorded-before-running" },
    files: [],
    target: "octo/recorded-before-running",
    changes: ["create repository octo/recorded-before-running"],
    argsHash: "0123456789ab",
    exp: Date.now() + 5 * 60 * 1000,
    ...overrides,
  };
  const payload = Buffer.from(JSON.stringify(intent), "utf8").toString("base64url");
  const sig = createHmac("sha256", key).update(payload).digest("base64url");
  return { token: `${payload}.${sig}`, jti: intent.jti };
}

const order = () => {
  const events = [];
  return {
    events,
    store: {
      enabled: () => true,
      async claim(jti) {
        events.push(`claim:${jti}`);
        return "claimed";
      },
    },
    noteWrite: () => events.push("write"),
  };
};

test("the use is recorded before the write executes", async () => {
  const { events, store, noteWrite } = order();
  setApprovalUseStore(store);
  const { token, jti } = mintApprovalToken();
  const { calls, restore } = mockFetch(() => {
    noteWrite();
    return jsonRes({ full_name: "octo/recorded-before-running", html_url: "https://github.com/octo/x", default_branch: "main" }, 201);
  });
  try {
    const done = await consumeApproval(token, "approve");
    assert.equal(done.approved, true);
    assert.deepEqual(events, [`claim:${jti}`, "write"]);
    assert.equal(calls.length, 1);
  } finally {
    restore();
    setApprovalUseStore(null);
  }
});

test("a use that cannot be recorded stops the write", async () => {
  setApprovalUseStore({
    enabled: () => true,
    async claim() {
      throw Error("connection refused");
    },
  });
  const { token } = mintApprovalToken();
  const { calls, restore } = mockFetch(() => jsonRes({}, 201));
  try {
    await assert.rejects(consumeApproval(token, "approve"), /did not run/);
    assert.equal(calls.length, 0, "nothing may execute without the record");
  } finally {
    restore();
    setApprovalUseStore(null);
  }
});

test("a rejected confirmation is not blocked by a broken database", async () => {
  // nothing executes on a reject, so "don't run it" is already honoured
  setApprovalUseStore({
    enabled: () => true,
    async claim() {
      throw Error("connection refused");
    },
  });
  const { token } = mintApprovalToken();
  try {
    const done = await consumeApproval(token, "reject");
    assert.equal(done.rejected, true);
  } finally {
    setApprovalUseStore(null);
  }
});

test("an id the database already holds is refused before anything runs", async () => {
  setApprovalUseStore({ enabled: () => true, claim: async () => "reused" });
  const { token } = mintApprovalToken();
  const { calls, restore } = mockFetch(() => jsonRes({}, 201));
  try {
    await assert.rejects(consumeApproval(token, "approve"), /already used/);
    assert.equal(calls.length, 0);
  } finally {
    restore();
    setApprovalUseStore(null);
  }
});

test("without a database the per-instance set still guards a replay", async () => {
  setApprovalUseStore(null);
  const { token } = mintApprovalToken();
  const { calls, restore } = mockFetch(() =>
    jsonRes({ full_name: "octo/x", html_url: "https://github.com/octo/x", default_branch: "main" }, 201),
  );
  try {
    assert.equal((await consumeApproval(token, "approve")).approved, true);
    await assert.rejects(consumeApproval(token, "approve"), /already used/);
    assert.equal(calls.length, 1);
  } finally {
    restore();
  }
});
