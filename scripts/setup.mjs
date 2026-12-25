#!/usr/bin/env node
// One-command local setup — the direct, no-Vercel way to run Nexus.
//
//   npm install
//   npm run setup
//
// Asks for the Arena API key (and optionally connector tokens), writes
// them to .env.local (gitignored, local only), generates the access key
// Nexus needs when it runs as its own server, prints the login box, and
// can build + start Nexus right away. Existing values are kept when you
// press Enter; values already set are never printed back.

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function generateAccessKey() {
  return randomBytes(24).toString("base64url");
}

export function parseEnvFile(text) {
  const vars = new Map();
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      try {
        value = JSON.parse(value);
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1);
    }
    vars.set(match[1], value);
  }
  return vars;
}

export function serializeEnv(vars) {
  const lines = [];
  for (const [key, value] of vars) {
    lines.push(
      !value || !/[\s#"]/.test(value)
        ? `${key}=${value || ""}`
        : `${key}=${JSON.stringify(value)}`,
    );
  }
  return lines.length ? lines.join("\n") + "\n" : "";
}

// Optional connector settings, asked only if the user opts in. Each maps
// to the server env vars documented in .env.example; Enter skips/keeps.
export const OPTIONAL_CONNECTOR_VARS = [
  ["GITHUB_TOKEN", "GitHub token"],
  ["VERCEL_TOKEN", "Vercel token"],
  ["NETLIFY_AUTH_TOKEN", "Netlify token"],
  ["NETLIFY_SITE_ID", "Netlify site id"],
  ["GITLAB_TOKEN", "GitLab token"],
  ["SUPABASE_URL", "Supabase URL (https://xxx.supabase.co)"],
  ["SUPABASE_SERVICE_ROLE_KEY", "Supabase service-role key (server-only)"],
  ["NEON_CONNECTION_STRING", "Neon connection string"],
  ["CLOUDFLARE_API_TOKEN", "Cloudflare API token"],
  ["CLOUDFLARE_ZONE_ID", "Cloudflare zone id"],
  ["SENTRY_AUTH_TOKEN", "Sentry auth token"],
  ["SENTRY_ORG", "Sentry org slug"],
  ["RENDER_API_TOKEN", "Render API token"],
  ["RENDER_SERVICE_ID", "Render service id"],
  ["HUGGINGFACE_TOKEN", "Hugging Face token"],
  ["GITHUB_OAUTH_CLIENT_ID", "GitHub OAuth client id (per-user Connect button)"],
  ["GITHUB_OAUTH_CLIENT_SECRET", "GitHub OAuth client secret"],
  ["NEXUS_SESSION_SECRET", "Session secret (encrypts the per-user GitHub cookie)"],
];

// Line input with an explicit queue: piped answers can arrive all at
// once, and a naive question-per-line reader would drop buffered lines.
// Resolves null when the stream ends, "" for a bare Enter.
let lineInterface = null;
let lineClosed = false;
const lineQueue = [];
let lineWaiter = null;
function reader() {
  if (!lineInterface) {
    lineInterface = createInterface({ input: process.stdin, terminal: false });
    lineInterface.on("line", (line) => {
      if (lineWaiter) {
        const waiter = lineWaiter;
        lineWaiter = null;
        waiter(line.trim());
      } else {
        lineQueue.push(line.trim());
      }
    });
    lineInterface.on("close", () => {
      lineClosed = true;
      if (lineWaiter) {
        const waiter = lineWaiter;
        lineWaiter = null;
        waiter(null);
      }
    });
  }
  return lineInterface;
}

function askLine(promptText) {
  reader();
  process.stdout.write(promptText);
  if (lineQueue.length) return Promise.resolve(lineQueue.shift());
  if (lineClosed) return Promise.resolve(null);
  return new Promise((resolve) => {
    lineWaiter = resolve;
  });
}

// Masked input on a real terminal (keys never echo); plain line input
// when stdin is piped.
function askSecret(promptText) {
  if (!process.stdin.isTTY) return askLine(promptText).then((v) => v ?? "");
  const input = process.stdin;
  const output = process.stdout;
  return new Promise((resolve) => {
    output.write(promptText);
    let value = "";
    const cleanup = () => {
      input.removeListener("data", onData);
      input.setRawMode(false);
      input.pause();
    };
    const onData = (buf) => {
      for (const ch of buf.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          output.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value) {
            value = value.slice(0, -1);
            output.write("\b \b");
          }
          continue;
        }
        if (ch < " ") continue;
        value += ch;
        output.write("*");
      }
    };
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

async function askYesNo(promptText, fallback) {
  const answer = await askLine(promptText);
  if (answer === null) return false; // input ended: never guess "yes"
  const normalized = answer.toLowerCase();
  if (["y", "yes"].includes(normalized)) return true;
  if (["n", "no"].includes(normalized)) return false;
  return fallback;
}

async function main() {
  const envPath = path.join(process.cwd(), ".env.local");
  const vars = existsSync(envPath)
    ? parseEnvFile(readFileSync(envPath, "utf8"))
    : new Map();
  const has = (key) => vars.has(key) && vars.get(key) !== "";

  console.log("Nexus setup — the direct way to run Nexus on your own machine.");
  console.log("No Vercel needed. Press Enter to skip anything optional.\n");

  const arenaAnswer = await askSecret(
    has("ARENA_API_KEY")
      ? "Arena API key (already set — Enter keeps it, type to replace): "
      : "Arena API key (needed for chat): ",
  );
  if (arenaAnswer) vars.set("ARENA_API_KEY", arenaAnswer);
  if (!has("ARENA_API_KEY"))
    console.log(
      "  Note: no Arena key yet — chat needs ARENA_API_KEY in .env.local (run setup again anytime to add it).",
    );

  let generatedKey = "";
  if (!has("NEXUS_ACCESS_KEY")) {
    generatedKey = generateAccessKey();
    vars.set("NEXUS_ACCESS_KEY", generatedKey);
  }

  if (
    await askYesNo(
      "Add connector tokens now (GitHub, Vercel, Netlify, ...)? [y/N] ",
      false,
    )
  ) {
    for (const [name, hint] of OPTIONAL_CONNECTOR_VARS) {
      const value = await askSecret(
        `${hint} [${name}]${has(name) ? " (Enter keeps current)" : " (Enter to skip)"}: `,
      );
      if (value) vars.set(name, value);
    }
  }

  writeFileSync(
    envPath,
    "# Written by `npm run setup`. Local only — this file is gitignored, never commit it.\n" +
      serializeEnv(vars),
  );
  console.log(`\nSaved to ${envPath}`);

  const port = vars.get("PORT") || process.env.PORT || "3000";
  console.log(
    [
      "",
      "———————————————————————————",
      "  Nexus is ready.",
      `  Open in your browser:  http://localhost:${port}`,
      "  Login username:        nexus",
      `  Login key:             ${generatedKey || "(the NEXUS_ACCESS_KEY already saved above)"}`,
      `  Other devices on your network can open http://<this-computer-IP>:${port} with the same key.`,
      "———————————————————————————",
      "",
    ].join("\n"),
  );

  if (!(await askYesNo("Start Nexus now? [Y/n] ", true))) {
    console.log("Start it anytime with:  npm start");
    return;
  }

  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const shell = process.platform === "win32";
  if (!existsSync(path.join(process.cwd(), ".next", "BUILD_ID"))) {
    console.log("Building Nexus (first time only)…");
    const built = spawnSync(npm, ["run", "build"], { stdio: "inherit", shell });
    if (built.status !== 0) {
      console.log("Build failed — run `npm run build` to see the full error.");
      process.exit(built.status || 1);
    }
  }
  console.log("Starting Nexus — press Ctrl+C to stop.\n");
  const started = spawnSync(npm, ["start"], { stdio: "inherit", shell });
  process.exit(started.status ?? 0);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(`Setup failed: ${error?.message || error}`);
    process.exit(1);
  });
}
