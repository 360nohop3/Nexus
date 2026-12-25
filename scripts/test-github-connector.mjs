#!/usr/bin/env node
// Live test for the GitHub connector against the real GitHub API.
//
//   npm run test:github                  # read-only: status + list issues
//   npm run test:github -- --write       # + create/commit/verify/delete
//                                          a private throwaway test repo
//   npm run test:github -- owner/repo    # read from a different repo
//
// Needs GITHUB_TOKEN in the environment, or in .env.local (written by
// `npm run setup`). The token is never printed. The write test needs a
// token that can create repositories (classic PAT with `repo` scope, or
// fine-grained with Administration on the account).

import { readFileSync } from "node:fs";
import path from "node:path";
import {
  connectorsStatus,
  consumeApproval,
  listGitHubIssues,
} from "../src/lib/connectors.mjs";
import { registry } from "../src/lib/tools.mjs";
import { parseEnvFile } from "./setup.mjs";

const WRITE = process.argv.includes("--write");
const positional = process.argv.slice(2).find((a) => !a.startsWith("--"));
const readRepo = positional || process.env.NEXUS_GITHUB_REPO || "360nohop3/Nexus";

let failures = 0;
const step = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};

function tokenFromEnv() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try {
    return (
      parseEnvFile(
        readFileSync(path.join(process.cwd(), ".env.local"), "utf8"),
      ).get("GITHUB_TOKEN") || ""
    );
  } catch {
    return "";
  }
}

async function main() {
  const token = tokenFromEnv();
  if (!token) {
    console.log("FAIL  no GITHUB_TOKEN found — run `npm run setup` and add one, then retry.");
    process.exit(1);
  }
  process.env.GITHUB_TOKEN = token;
  const tools = registry("");
  const names = tools.map((t) => t.spec.function.name);
  const findTool = (name) => tools.find((t) => t.spec.function.name === name);

  step(
    ["create_github_repo", "commit_to_github", "list_github_issues"].every((n) =>
      names.includes(n),
    ),
    "GitHub tools registered",
    "create_github_repo, commit_to_github, list_github_issues",
  );

  const status = await connectorsStatus();
  const gh = status.connectors.find((c) => c.id === "github");
  step(
    gh.status === "connected",
    "status probe (GET api.github.com/user)",
    `${gh.status}${gh.detail ? ` (${gh.detail})` : ""}`,
  );

  const [owner, repo] = readRepo.split("/");
  try {
    const listed = await listGitHubIssues({ token, owner, repo, state: "all", limit: 3 });
    step(
      true,
      `list issues in ${readRepo}`,
      `${listed.issues.length} issue(s) returned (showing first 3)`,
    );
    for (const issue of listed.issues)
      console.log(`       #${issue.number} ${issue.title} [${issue.state}]`);
  } catch (error) {
    step(false, `list issues in ${readRepo}`, error.message);
  }

  if (!WRITE) {
    console.log("\nRead-only test done. Add --write to also test create + commit + cleanup.");
    process.exit(failures ? 1 : 0);
  }

  console.log("\nWrite test: creating a PRIVATE throwaway repo, committing one file, verifying, then deleting it…");
  const repoName = `nexus-connector-test-${Date.now().toString(36)}`;
  let createdFull = null;
  try {
    const pending = await findTool("create_github_repo").run(
      { name: repoName, private: true },
      () => {},
    );
    step(
      pending.approval_required === true,
      "create is gated by approval (nothing runs yet)",
      pending.target,
    );
    const done = await consumeApproval(pending.approvalId, "approve");
    createdFull = done.result.repo;
    step(true, "repo created after approval", done.result.url || createdFull);
  } catch (error) {
    step(false, "create test repo", error.message);
  }

  if (createdFull) {
    try {
      const available = new Map([
        ["index.html", Buffer.from("<h1>Nexus GitHub connector test</h1>\n")],
      ]);
      const pending = await findTool("commit_to_github").run(
        {
          repo: createdFull,
          message: "Nexus connector test commit",
          files: [{ name: "index.html" }],
        },
        () => {},
        available,
      );
      step(
        pending.approval_required === true,
        "commit is gated by approval (nothing runs yet)",
        pending.target,
      );
      const done = await consumeApproval(pending.approvalId, "approve");
      step(true, "file committed after approval", done.result.committed || done.result.summary);
    } catch (error) {
      step(false, "commit test file", error.message);
    }

    try {
      const res = await fetch(
        `https://api.github.com/repos/${createdFull}/contents/index.html`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
        },
      );
      const body = res.ok ? await res.json() : null;
      step(res.ok, "file readable on GitHub", body ? `${body.path} (${body.size} bytes)` : `HTTP ${res.status}`);
    } catch (error) {
      step(false, "verify file on GitHub", error.message);
    }

    try {
      const res = await fetch(`https://api.github.com/repos/${createdFull}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      });
      step(
        res.status === 204,
        "cleanup: test repo deleted",
        res.status === 204 ? createdFull : `HTTP ${res.status} — delete manually: ${createdFull}`,
      );
    } catch (error) {
      step(false, "cleanup: delete test repo", `${error.message} — delete manually: ${createdFull}`);
    }
  }

  console.log(failures ? `\n${failures} step(s) failed.` : "\nAll steps passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.log(`FAIL  unexpected error — ${error?.message || error}`);
  process.exit(1);
});
