# Nexus — Master Pending List

Everything outstanding, grouped. Tags: **[YOU]** owner action ·
**[ME]** assistant can build · **[DECIDE]** needs your call.
Full per-connector token steps: [CONNECTORS-SETUP.md](CONNECTORS-SETUP.md).

## A. Connector tokens — [YOU] (~2 min each, paste into Vercel Production env)

- [x] **Vercel** → `VERCEL_TOKEN` — **done, verified live 2026-12-26** (panel shows Connected; `list_vercel_projects` returned the account's 14 projects). Optional `VERCEL_TEAM_ID` still open.
- [ ] **Netlify** → `NETLIFY_AUTH_TOKEN` (optional `NETLIFY_SITE_ID`)
- [ ] **GitLab** → `GITLAB_TOKEN`, scope `api` (optional `GITLAB_URL`)
- [ ] **Hugging Face** → `HUGGINGFACE_TOKEN`, Write role
- [ ] **Supabase** → create free project, then `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`
- [ ] **Neon** → create free database, then `NEON_CONNECTION_STRING` (pooled)
- [ ] **Cloudflare** → `CLOUDFLARE_API_TOKEN` (Edit zone DNS template) + `CLOUDFLARE_ZONE_ID`
- [ ] **Sentry** → `SENTRY_AUTH_TOKEN` + `SENTRY_ORG`
- [ ] **Render** → `RENDER_API_TOKEN` (optional `RENDER_SERVICE_ID`)
- [ ] After each: say "done" → assistant redeploys (~1 min) → panel flips to Connected

## B. Platform & accounts — [YOU]

- [ ] **Arena API**: buy credits/upgrade (in progress). Same key = nothing to change.
      New key = paste into Vercel `ARENA_API_KEY` (never chat) → assistant redeploys + verifies.
- [ ] Share Arena's per-model price list (public info) → assistant computes safe Pro usage pools.
- [ ] Set **`NEXUS_SESSION_SECRET`** in Vercel (any long random string) — currently derived from the access key.
- [ ] Upgrade **Vercel to Pro** (~$20/mo) before charging — Hobby plan bars commercial use.
- [ ] Fix **auto-deploy**: reconnect the Git integration in Vercel so merges deploy themselves
      (currently every deploy is triggered manually).
- [ ] Verify the GitHub OAuth App still has **"Expire user access tokens" OFF** (Advanced settings).
- [ ] Optional: set `ARENA_DEFAULT_MODEL` (which model "Auto" picks).
- [ ] Optional: custom domain instead of `*.vercel.app`.
- [ ] Optional: `NEXUS_GITHUB_REPO=owner/repo` default commit target.
- [ ] Cleanup: delete test repos `nexus-test-1` (and `nexus-oauth-test` if created). — Assistant checked 2026-12-21: the Arena GitHub integration can only see the Nexus repo, so it cannot verify/delete them; please check github.com/360nohop3?tab=repositories and delete if present.

## C. Security hardening — [ME] / [DECIDE]

- [x] **[ME]** Move approval signing to a dedicated server-only secret — code done (`NEXUS_APPROVAL_SECRET` preferred, falls back to `NEXUS_ACCESS_KEY`); **[YOU]** set a random value in Vercel env (see `docs/ROTATION.md`).
- [x] **[DECIDE+ME]** Fail-closed session secret — code done: set `NEXUS_REQUIRE_SESSION_SECRET=1` and cookie crypto refuses access-key derivation (connect answers 503, callback bounces, until the dedicated secret exists). **[YOU]** set `NEXUS_SESSION_SECRET` in Vercel, redeploy, then flip the flag.
- [x] **[ME]** Secret-rotation runbook — done: `docs/ROTATION.md` (per-secret blast radius + leak order).
- [x] **[ME]** Pre-launch abuse audit — done: `limited()` rate limits now on chat/upload/media/bridge/approve/connect/disconnect **plus convert, tools/web, tools/proxy, guest/models** (were missing); upload 5 MB / convert 4 MB caps verified; approvals single-use + tamper-evident. Known residual: rate limits are per-instance in-memory (reset on deploy, not shared across regions) — fine at current scale; revisit with Phase 2 metering.
- [ ] **[YOU]** Rotate any token that was ever pasted outside Vercel env.

## D. Phase 2 — real multi-user (the big build) — [ME] after [DECIDE] scope

- [ ] **[DECIDE]** Accounts approach: email/password vs social (Google/GitHub) vs magic link.
- [ ] Sign-up / login; replace the shared `NEXUS_ACCESS_KEY` Basic gate.
- [ ] Database-backed sessions + per-user encrypted token vault (connections follow the user across devices).
- [ ] Per-user connection for the other 9 connectors (GitHub-button pattern generalized;
      today they run on owner env tokens).
- [ ] Server-side per-user auto-approve preferences (today: per-browser localStorage).
- [ ] Chat history sync across devices (today: per-browser).
- [ ] Password reset, email verification, account deletion (compliance basics).

## E. Billing & pricing — [DECIDE] + [ME]

- [ ] **[DECIDE]** Final tiers: Free (capped) / Pro $19/mo / Heavy $39/mo; India ₹999/mo optional.
- [ ] **[DECIDE]** Payments: Razorpay (UPI-first, India) and/or Stripe (global cards).
- [ ] **[ME]** Usage metering: per-user credit pool by model cost; free-tier daily caps; Pro pool enforcement.
- [ ] **[ME]** Paywall UX: locked connectors/models on Free, upgrade prompts, billing page.
- [ ] **[YOU+ME]** Measure real Arena cost per active user for ~2 weeks after connector launch → tune pools/prices.
- [x] **[ME]** Privacy policy + terms pages — draft pages live at `/privacy` and `/terms` (linked in the Connect panel footer). **[YOU]** review + fill bracketed placeholders (contact email, legal name/jurisdiction, processor) before enabling payments.
- [ ] **[DECIDE]** Refund/grace handling (failed renewals, downgrade behavior).

## F. Live verification — [YOU+ME] together

- [ ] Finish the GitHub re-test (create `nexus-oauth-test` + commit via own OAuth, toggle ON).
- [ ] Incognito stranger journey: fresh visit → connect GitHub → write → disconnect.
- [ ] One live pass per connector: Vercel deploy · Netlify deploy · GitLab project/commit ·
      HF repo create · Supabase query+insert · Neon read+write (write asks ✓) ·
      Cloudflare DNS list+update · Sentry list+resolve · Render deploy trigger.
- [ ] Mobile pass: Connect panel toggles/links, PWA install + service-worker update flow.
- [ ] Offline/reconnect behavior sanity check.

## G. Dormant capability keys (built, waiting on keys) — [YOU]

- [ ] `OPENAI_API_KEY` → Whisper transcription + TTS + image fallback.
- [ ] `FAL_KEY` → image/video generation.
- [ ] `TAVILY_API_KEY` (or `EXA_API_KEY` / `FIRECRAWL_API_KEY`) → search beyond keyless fallback.
- [ ] `UNSTRUCTURED_API_KEY` → document parsing.
- [ ] **[DECIDE]** `NEXUS_DOCUMENTS=1` on/off.

## H. Product polish — [ME] / [DECIDE]

- [ ] **[DECIDE]** Model access by tier (e.g. light models on Free, Opus-class on Pro+).
- [x] **[ME]** First-run onboarding — done: 3-step guide at the top of the Connect panel (signed in → Connect GitHub → prefills a guided first-commit prompt into the message box). Dismissable, stored locally.
- [x] **[ME]** In-panel "paste your token" — done: per-connector paste forms in the Connect panel. Credentials live only in tab sessionStorage, ride along as a request header, are used server-side for those requests only (never persisted/logged), and beat env fallbacks per-request. GitHub excluded (OAuth button). Strict server-side parsing (id allowlist, size caps).
- [x] **[ME]** "What's new" panel — done: header button + entries list + "New" badge on the Connect button until viewed.
- [ ] **[DECIDE]** Support email + custom domain for trust/payments.
- [ ] **[ME]** Dogfood Sentry (once its token is set): production error visibility for Nexus itself. — Blocked on the Sentry token (§A); connector tools are ready.

## I. Tools — the road to 50 — [ME]

Started at 25 tools (18 connector + 7 core). **Target reached: 50 tools** (43 connector + 7 core) — Batch 4 added `regex_test` as a core tool.

- [x] **Batch 1 — GitHub expansion (+8 → 33)**: `get_github_repo`,
  `list_github_branches`, `get_github_file`, `list_github_commits`,
  `search_github_repositories`, `list_github_pull_requests`,
  `create_github_issue` (gated), `fork_github_repo` (gated).
- [x] **Batch 2 — Deploy platforms (+7 → 40)**: `list_vercel_projects`,
  `list_vercel_deployments`, `get_vercel_deployment`, `list_netlify_sites`,
  `list_netlify_deploys`, `list_render_services`, `list_render_deploys`.
- [x] **Batch 3 — Hosts & data (+6 → 46)**: `get_gitlab_project`,
  `list_gitlab_issues`, `list_github_releases`, `hf_get_repo_info`,
  `supabase_list_tables`, `supabase_list_storage_buckets`.
- [x] **Batch 4 — Core & misc (+4 → 50)**: `neon_list_tables`,
  `sentry_get_issue`, `cloudflare_list_zones`, `regex_test`.

## Explicitly NOT pending (done & live)

- Chat + model picker (26+ Arena models, multi-select, arena-auto).
- GitHub per-user OAuth connect/disconnect (encrypted httpOnly cookie, no DB).
- Server-enforced single-use approvals + per-connector auto-approve toggles (Neon SQL excluded).
- All 10 connectors' code: 50 tools total (§I complete), probes, status panel with Get-token links.
- Files → GitHub/GitLab commits and Vercel/Netlify/Render deploys (conversation-file carry).
