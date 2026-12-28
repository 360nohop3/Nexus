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

## B2. Visual doctrine follow-ups — [ME]

Doctrine shipped (`src/lib/visual-doctrine.mjs`, palette `institutional`, paper
surface). Missing natives, currently routed to a `miniapp` canvas:

- [x] **dashboard** widget — KPI cards + trend + table in one card, no iframe
- [x] **flowchart / architecture** widget — flowchart shipped: shaped nodes, layered layout, labelled routed edges, cycles drawn back; architecture sketches still go to a canvas
- [x] **sortable, filterable table** — `sheet` sorts, filters and totals what is visible; `compare` sorts and marks differences
- [x] **reactive calculator** — inputs recompute outputs and bars in place, no model turn
- [x] **horizontal bar** chart kind (21 kinds now)
- [x] map interactivity (pan/zoom) — drag, wheel and pinch, clamped 1×–7×, reset, screen-space label thinning

## C. Security hardening — [ME] / [DECIDE]

- [x] **[ME]** Move approval signing to a dedicated server-only secret — code done (`NEXUS_APPROVAL_SECRET` preferred, falls back to `NEXUS_ACCESS_KEY`); **[YOU]** set a random value in Vercel env (see `docs/ROTATION.md`).
- [x] **[DECIDE+ME]** Fail-closed session secret — code done: set `NEXUS_REQUIRE_SESSION_SECRET=1` and cookie crypto refuses access-key derivation (connect answers 503, callback bounces, until the dedicated secret exists). **[YOU]** set `NEXUS_SESSION_SECRET` in Vercel, redeploy, then flip the flag.
- [x] **[ME]** Secret-rotation runbook — done: `docs/ROTATION.md` (per-secret blast radius + leak order).
- [x] **[ME]** Pre-launch abuse audit — done: `limited()` rate limits now on chat/upload/media/bridge/approve/connect/disconnect **plus convert, tools/web, tools/proxy, guest/models** (were missing); upload 5 MB / convert 4 MB caps verified; approvals single-use + tamper-evident. Known residual: rate limits are per-instance in-memory (reset on deploy, not shared across regions) — fine at current scale; revisit with Phase 2 metering.
- [ ] **[YOU]** Rotate any token that was ever pasted outside Vercel env.

## D. Phase 2 — real multi-user

Decisions locked (owner, 2026-12-26): **GitHub social login** (reuses the
existing OAuth App), accounts additive first (shared access-key gate stays
until the vault is proven, then gate replacement is Phase 2b).

**Phase 2a — shipped (dormant until `DATABASE_URL` is set):**

- [x] Postgres layer (`src/lib/db.mjs`, `pg`): auto-created `nexus_` tables
      (users, sessions, user_tokens, autoapprove, workspaces).
- [x] Sign in with GitHub: purpose=login OAuth state on the existing single
      callback → account row + 90-day DB session cookie (`nexus-user`);
      sign-in also connects GitHub (`nexus-gh`). Panel account box +
      sign out. No password/email stored (identity from GitHub).
- [x] Per-user encrypted token vault for the other 9 connectors:
      POST/DELETE `/api/auth/tokens` (AES-256-GCM at rest, values never
      returned). Panel paste saves to the vault when signed in (plus the
      existing tab-only paste). Chat/status/approve/session routes merge
      vault credentials under tab-pasted ones (paste > vault > env).
- [x] Server-side auto-approve prefs: `/api/auth/autoapprove` + `me`
      payload; panel toggle writes through when signed in, approval card
      honors the server value. Neon still always asks.
- [x] Account deletion endpoint (cascades sessions/vault/prefs/workspace).
- [x] Google sign-in (dormant): `src/lib/google-oauth.mjs` (OIDC + PKCE, signed
      session-bound state, userinfo), `POST /api/auth/google/connect` and
      `GET /api/auth/google/callback`, `upsertGoogleUser` with the
      verified-email linking rule and a readable refusal on conflict, a
      migration making `github_id`/`login` nullable with
      `google_id`/`email`/`email_verified` and a unique index on
      `lower(email)`, and per-provider buttons in the panel account box.
      Live only once `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and
      `DATABASE_URL` exist.

**Phase 2b — next, after `DATABASE_URL` is set and 2a is verified live:**

- [YOU] Set `DATABASE_URL` (Neon pooled string works; `NEON_CONNECTION_STRING`
      is also accepted) + `NEXUS_SESSION_SECRET` (it now also keys vault
      encryption — set it BEFORE anyone saves vault tokens).
- [ ] Replace the shared `NEXUS_ACCESS_KEY` gate with account sessions
      (keep owner break-glass key), incl. invite/open-signup decision.
- [ ] Chat/workpace sync across devices: the shell's incremental
      `/api/workspace` protocol needs a live DB to verify against;
      `nexus_workspaces` table is ready, endpoint activation is 2b.
- [ ] Per-connector OAuth buttons for the other 9 (today: vault paste
      form / owner env), beyond GitHub.
- [ ] Email/password accounts or magic links only if decided later;
      password reset + email verification apply only then.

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
- [x] **[ME]** Message rail — done: every sent bubble has edit, copy and regenerate-from-here as real buttons; regenerate and edit share one truncation routine, so they cut the thread identically.
- [x] **[ME]** Slow-network honesty — done: the waiting capsule counts real seconds, says so plainly past 20 s and offers the stop; stopping flips the button and the line before the fetch is aborted.
- [x] **[ME]** History export — done: `Export JSON` in the history pane writes a real file from a pure payload builder, with an honest count of what is on this device.
- [x] **[ME]** Keyboard/screen-reader pass — done: Tab is trapped inside an open sheet, focus returns to its trigger, history rows and the More control carry labels, quiz scores are `role="status" aria-live="polite"`. No assistive-technology test has been run on real hardware; that remains open.
- [x] **[ME]** Durable single-use approvals — signed approval tokens claim their id in `nexus_approval_uses`, so a replay is refused on any instance and after a deploy; per-process fallback documented.
- [x] **[ME]** Shared rate limiter — done: Postgres fixed-window counter (`nexus_rate_limits`) when a database exists, per-process Map as the documented fallback, database errors degrade instead of failing the request.
- [x] **[ME]** One error envelope — done: every API route is behind `withErrors`, every response carries `X-Request-Id`, bodies are `{error, code, requestId}`, unknown throws log under that id and answer with a plain sentence, and the shell prints a short `ref …`.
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

## J. Claude-style capabilities — [ME]

- [x] **Artifact canvas** (side panel): live sandboxed preview, Preview/Code
      tabs, per-artifact version history, share links that carry the artifact
      inside the URL fragment (`/artifact.html#a=z…`, no storage, no expiry),
      highlight-to-edit (select text in the preview → "Edit selection" →
      quoted into the composer), and a mounted iframe that keeps app state
      while you keep chatting.
- [x] **MCP Apps** (Connectors → MCP Apps): connect any MCP server, list its
      tools/prompts/resources, run tools, read resources, and mount a tool's
      `ui://` resource as a sandboxed live panel fed with the result.
- [x] **Bridge grew real calls**: `mcp-call` (`tools/call`) and `mcp-read`
      (`resources/read`) behind the same SSRF/size/secret-scrub guards as
      discovery, with the `Mcp-Session-Id` handshake and best-effort DELETE.
- [x] **Connector skills**: per-connector playbooks (`src/lib/skills.mjs`)
      appended to the system prompt only when that connector's tools are
      enabled for the turn.
- [ ] **Not built — computer use**: needs a real sandboxed desktop (screen,
      mouse, keyboard). Out of scope on Vercel serverless; would need a VM
      worker. Listed here so it is a decision, not a surprise.

## K. Interactive widgets — [ME] (built, shipped)

37 widget types, one shared renderer for both UIs (`public/widgets.mjs`),
one schema/prompt contract (`public/widgets-schema.mjs`, `src/lib/widget-prompt.mjs`).

- [x] **Protocol**: the model ends a reply with a ```` ```nexus-widget ```` block;
      fences are filtered out of the prose (streaming-safe, so JSON never flashes)
      and the real widget mounts under the answer. A click becomes the user's next
      message. Max 6 per reply, every field validated and capped before render.
- [x] **Ask**: poll, mcq, chips, pick, form, rating, onboarding, checkin.
- [x] **Study**: flashcards, quiz, quiz-from-file, tutor, timeline, concept map.
- [x] **Data**: chart (a real engine, below), compare, sheet
      (editable, totals, CSV out), map (schematic ground, pan/zoom, OSM links), schedule, diff.
- [x] **Charts**: `public/charts.mjs`, twenty-one kinds — line, area, bar,
      horizontal bar, stacked bar, pie, donut, histogram, scatter, bubble, box,
      violin, heatmap, radar, waterfall, funnel, Gantt, treemap, sunburst,
      Pareto, candlestick. Plain palette fills, hairline outlines — no gradient
      sheen, no glow, no filter effects — and six curated palettes
      (premium/aurora/ember/tide/mono/institutional — no arbitrary hexes). Two
      compared series read as a versus chart with paired colours.
      Tapping the plot fills the screen (Escape, backdrop or ✕ to leave); the
      exact numbers stay available in the table view.
- [x] **Creative**: slides, storybook, audio, stylepicker, image variants,
      mini-app and code playground (both sandboxed, no same-origin).
- [x] **Work**: booking, products, recipe, itinerary, board, recap, goal tracker.
- [x] **Gallery**: `/widgets.html` renders every type with the real renderer, so
      the set can be inspected without spending model turns.
- [ ] Persisting widgets across reload is deliberately out of scope: the widget
      lives for the session, the transcript keeps the prose and your answers.

## Explicitly NOT pending (done & live)

- Chat + model picker (26+ Arena models, multi-select, arena-auto).
- GitHub per-user OAuth connect/disconnect (encrypted httpOnly cookie, no DB).
- Server-enforced single-use approvals + per-connector auto-approve toggles (Neon SQL excluded).
- All 10 connectors' code: 51 tools total (§I complete, incl. ZIP-to-GitHub), probes, status panel with Get-token links.
- Files → GitHub/GitLab commits and Vercel/Netlify/Render deploys (conversation-file carry).
- Widgets: 37 types incl. reactive `calculator` (no eval), `dashboard` with honest baselines, `flowchart` with routed edges, sortable `sheet`/`compare`, pan/zoom `map`.
- Charts: 21 kinds, plain marks (no glow/gradient sheen), value tables, full-screen view, six palettes.
- Message controls: edit with correct truncation, copy, regenerate-from-here, per-chat delete, history search/rename/pin, JSON export.
- One-command service-worker bumps (`npm run sw:bump`, `sw:check` in CI) and prompt fixtures that run without keys (`npm run eval:dry`).
