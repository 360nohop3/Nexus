# Connecting the Top 10 coding connectors

Nexus ships with 10 connectors built in. A connector becomes usable the
moment its token(s) exist in the deployment's environment — the Connect
panel then flips it to **Connected** and its tools appear in chat. GitHub
additionally supports per-visitor OAuth ("Connect GitHub" button); the
rest use deployment env vars set by the owner (**Settings → Environment
Variables → Production** in Vercel).

**Quick try without env vars:** every non-GitHub connector also accepts a
*pasted* token in the Connect panel ("Paste your token"). It is kept only
in that tab's session storage, sent over HTTPS with your own requests,
used for those requests only, and forgotten when the tab closes. Env vars
remain the right permanent setup (all visitors, all devices); pasting is
for trying things out or using your own accounts on someone else's
deployment.

## The 3-step loop (same for every connector)

1. Create the token at the provider link below (each ~2 minutes).
2. Paste it into Vercel → your project → **Settings → Environment
   Variables → Production** under the exact variable name(s) listed.
   Never paste tokens into chat or page code — Vercel env only.
3. Tell the assistant "done" — a redeploy applies the new env vars, and
   each connector is verified live via the Connect panel probe.

Suggested order: **Vercel → Netlify → GitLab → Hugging Face** (quick
tokens), then **Supabase / Neon** (need a free project/database first),
then **Cloudflare / Sentry / Render** as needed.

## Per-connector cheat sheet

### Vercel — deploy sites to production
- Token: <https://vercel.com/account/tokens> → *Create Token* (any name).
- Env: `VERCEL_TOKEN`. Optional `VERCEL_TEAM_ID` for a team scope.
- Note: deploy targets are guarded so Nexus cannot overwrite a protected
  or its own project.

### Netlify — deploy static/JAMstack sites
- Token: <https://app.netlify.com/user/applications> → *New access token*.
- Env: `NETLIFY_AUTH_TOKEN`. Optional `NETLIFY_SITE_ID` (Site settings →
  General → *Site ID*) to deploy into an existing site instead of a new one.

### GitLab — second Git host
- Token: <https://gitlab.com/-/user_settings/personal_access_tokens> →
  name it, tick the **`api`** scope, create, copy once.
- Env: `GITLAB_TOKEN`. Self-hosted? Add `GITLAB_URL` with your instance URL.

### Hugging Face — models, datasets, Spaces
- Token: <https://huggingface.co/settings/tokens> → *Create new token*
  with **Write** access (read-only cannot create repos).
- Env: `HUGGINGFACE_TOKEN` (or `HF_TOKEN`).

### Supabase — Postgres backend (query + insert)
- First create a free project at <https://supabase.com/dashboard>.
- Values: project **Settings → API** → Project URL + `service_role` key.
- Env: `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`.
- ⚠️ The service-role key bypasses row-level security. It stays
  server-side in Vercel env only — never expose it in client code or chat.

### Neon — serverless Postgres (run SQL)
- First create a database/project at <https://console.neon.tech>.
- Connection string: project dashboard → **Connect** → pooled connection
  string (it contains your password — server-side only).
- Env: `NEON_CONNECTION_STRING`. (API keys live under account settings →
  *API keys* if you ever need them.)
- Note: SQL **writes always show a confirmation card** — auto-approve
  never applies to SQL.

### Cloudflare — DNS records
- Token: <https://dash.cloudflare.com/profile/api-tokens> → *Create Token*
  → start from **Edit zone DNS** template (scoped to your zone).
- Env: `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ZONE_ID` (zone overview →
  right-hand *Zone ID*).

### Sentry — error monitoring
- Token: <https://sentry.io/settings/account/api/auth-tokens/> →
  *Create New Token*; grant read/write for org, projects and issues.
- Env: `SENTRY_AUTH_TOKEN` + `SENTRY_ORG` (your org slug from the URL).

### Render — deploy backends/APIs
- Token: <https://dashboard.render.com/u/settings> → *API Keys* →
  *Create API Key*.
- Env: `RENDER_API_TOKEN`. Optional `RENDER_SERVICE_ID` (a service's
  *Settings* page) to target one specific service by default.

### GitHub — done via OAuth button
- Visitors connect their own account with the **Connect GitHub** button
  (owner setup: `GITHUB_OAUTH_CLIENT_ID` + `GITHUB_OAUTH_CLIENT_SECRET`
  from a GitHub OAuth App — see `.env.example`).
- Optional fallback token: <https://github.com/settings/tokens> (fine-grained
  PAT) → `GITHUB_TOKEN`. Leave unset for strict per-visitor mode.

## Verifying

After redeploy, open the app → **Connect** panel. Each configured
connector shows **Connected** with a live read-only probe (account/team/
org shown where available). Chat tools appear automatically; writes ask
for confirmation unless that connector's *Auto-approve writes* switch is
on (Neon SQL always asks).

## Security reminders

- Tokens live only in Vercel **Production** env vars (type *Sensitive*).
- Rotate a token immediately if it was ever pasted anywhere public.
- Prefer least-privilege scopes above; widen only when a tool errors.
