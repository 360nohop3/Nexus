// Phase 2 account database (Postgres via pg).
//
// Dormant until DATABASE_URL (preferred) or NEON_CONNECTION_STRING is
// set on the server. Once set, accounts, sessions, the per-user token
// vault, server-side auto-approve preferences and (later) chat-workspace
// sync live here. Tables are prefixed nexus_ so they can share a
// database with connector tools (Neon SQL, Supabase) without colliding
// with user tables. Schema is created idempotently on first use.
import pg from "pg";

const databaseUrl = () =>
  (process.env.DATABASE_URL || process.env.NEON_CONNECTION_STRING || "").trim();

export const accountsEnabled = () => !!databaseUrl();

let pool = null;
let schemaPromise = null;

function getPool() {
  if (pool) return pool;
  const connectionString = databaseUrl();
  if (!connectionString)
    throw Error("Accounts database is not configured.");
  const ssl =
    /sslmode=require|neon\.tech|supabase\.com|supabase\.co/.test(
      connectionString,
    )
      ? { rejectUnauthorized: true }
      : undefined;
  pool = new pg.Pool({
    connectionString,
    ssl,
    max: 3,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
  });
  // Idle-client errors (pooled connections cycling) must never crash
  // the process; real query errors still surface to their caller.
  pool.on("error", () => {});
  return pool;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nexus_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  github_id bigint UNIQUE,
  login text,
  name text,
  avatar_url text,
  google_id text UNIQUE,
  email text,
  email_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
-- Existing databases were created with github_id/login NOT NULL, which would
-- make a Google-only account impossible; relax them in place (idempotent).
ALTER TABLE nexus_users ALTER COLUMN github_id DROP NOT NULL;
ALTER TABLE nexus_users ALTER COLUMN login DROP NOT NULL;
ALTER TABLE nexus_users ADD COLUMN IF NOT EXISTS google_id text;
ALTER TABLE nexus_users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE nexus_users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS nexus_users_google_id_idx ON nexus_users (google_id);
-- one account per verified email, case-insensitively; NULLs are allowed many
CREATE UNIQUE INDEX IF NOT EXISTS nexus_users_email_idx ON nexus_users (lower(email));
-- Consumed approval ids, so a signed confirmation is single-use across
-- instances and deploys, not just inside one process.
CREATE TABLE IF NOT EXISTS nexus_approval_uses (
  jti text PRIMARY KEY,
  used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nexus_approval_uses_used_idx
  ON nexus_approval_uses (used_at);
-- Fixed-window rate limit counters, so a limit survives a deploy and is shared
-- across serverless instances instead of living in one process's Map.
CREATE TABLE IF NOT EXISTS nexus_rate_limits (
  bucket text PRIMARY KEY,
  count integer NOT NULL DEFAULT 0,
  reset_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS nexus_rate_limits_reset_idx
  ON nexus_rate_limits (reset_at);
CREATE TABLE IF NOT EXISTS nexus_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES nexus_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '90 days')
);
CREATE INDEX IF NOT EXISTS nexus_sessions_user_idx
  ON nexus_sessions (user_id);
CREATE TABLE IF NOT EXISTS nexus_user_tokens (
  user_id uuid NOT NULL REFERENCES nexus_users(id) ON DELETE CASCADE,
  connector text NOT NULL,
  fields_enc text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, connector)
);
CREATE TABLE IF NOT EXISTS nexus_autoapprove (
  user_id uuid NOT NULL REFERENCES nexus_users(id) ON DELETE CASCADE,
  connector text NOT NULL,
  enabled boolean NOT NULL,
  PRIMARY KEY (user_id, connector)
);
-- Streamed chat runs live here so a resume or a cancel can land on any
-- instance, not only the one streaming the turn (see lib/runs.mjs).
CREATE TABLE IF NOT EXISTS nexus_runs (
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'running',
  text text NOT NULL DEFAULT '',
  usage jsonb,
  error text,
  aborted boolean NOT NULL DEFAULT false,
  awaiting jsonb,
  artifacts jsonb NOT NULL DEFAULT '[]'::jsonb,
  seq integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS nexus_run_events (
  run_id text NOT NULL,
  seq integer NOT NULL,
  body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, seq)
);
CREATE TABLE IF NOT EXISTS nexus_workspaces (
  user_id uuid PRIMARY KEY REFERENCES nexus_users(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 0,
  data jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

export function ensureSchema() {
  if (!accountsEnabled())
    return Promise.reject(Error("Accounts database is not configured."));
  schemaPromise ??= getPool()
    .query(SCHEMA)
    .then(() => {})
    .catch((error) => {
      schemaPromise = null; // allow retry once the DB is reachable again
      throw error;
    });
  return schemaPromise;
}

export async function dbQuery(text, params = []) {
  await ensureSchema();
  return getPool().query(text, params);
}
