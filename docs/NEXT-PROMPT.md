# Nexus — the next-work prompt

A single, self-contained brief for whoever picks Nexus up next (human or agent).
It says what is already shipped, what is left on the assistant's side, the order
to do it in, how each item is proven, and what is blocked on the owner. Keep this
file true: when an item lands, tick it here and in `docs/PENDING.md`.

---

## 0. How to work (non-negotiable, learned the hard way)

1. **Branch.** Work on the session branch (`arena/44ef3c20-nexus`). Commit there,
   push there, open the PR from there. Never rename it, never work on `main`.
2. **Gates before every PR:** `npm test`, `npm run lint`, `npx tsc --noEmit`,
   `npx next build`. All four green, or the work is not done.
3. **Service worker.** Any change to a shell asset requires bumping
   `public/sw.js` (`nexus-shell-vNN-<slug>-<token>.js`) and the four assertions
   that pin the token: `tests/static-assets.test.mjs:43` and `:460`,
   `tests/file-persistence.test.mjs:47`, `tests/runs.test.mjs:257`,
   `tests/zip-commit.test.mjs:132`. Forgetting these is the most common red build.
4. **Test first, in the same commit.** Source-regex tests are the floor, not the
   ceiling. If the change touches `public/liquid-glass.html`, add assertions that
   are specific enough to fail when the behaviour is removed.
5. **Never claim untested behaviour.** There is no browser in the sandbox: no
   Chromium, no Playwright. Say "verified by tests/build/live sw token", not
   "verified in the UI". Every UI claim in a report must name its evidence.
6. **No secrets in chat, ever.** Keys go into Vercel env by the owner; the agent
   redeploys and confirms presence (names, not values). The agent may read env
   variable *names* through the Vercel connector (`list_env_vars`).
7. **Ship loop:** PR → `gh pr merge <n> --merge` → confirm via
   `gh pr view <n> --json state,mergeCommit` (merge prints nothing on success) →
   `create_deployment` (team `team_tzibkIeVIY6qKrXqXDKNm2oW`, project
   `prj_cormYr61XKPxNrfAAlxpyBWC2yJr`, repoId `1503846194`, ref `main`,
   target production) → wait ~90 s → fetch `https://upgrade-nexus-ai-assistant-1.vercel.app/sw.js`
   and confirm the new token is live.
8. **Standing design rules.** Plain marks, no neon/glow/bloom, no animated sheen,
   no fake progress or fake water fill, no emojis, restrained palette, never
   fabricate statistics/citations, label illustrative data, distinguish fact from
   assumption, premium restraint over decoration.
9. **Honesty over theatre.** If a task is blocked on a key, a decision or a
   missing environment, say so in one line and move to the next unblocked item.

---

## 1. Where Nexus stands (do not rebuild any of this)

- **Product:** one-page liquid-glass shell (`public/liquid-glass.html`, ~3.3k
  lines, two scripts), Next.js API layer, Arena models, 51 connector tools + 7
  core tools, 34 widget renderers, a 20-kind chart engine, artifact canvas, MCP
  apps, per-connector skills, connector token vault.
- **Shipped in the last four PRs:** plain charts (#68), run-light send button +
  endless lava + honest waiting capsule (#69), the visual doctrine + `institutional`
  palette + paper surface (#70), chat controls — message edit, five-then-More
  history, delete a chat, perfect-quiz confetti (#71).
- **Live:** https://upgrade-nexus-ai-assistant-1.vercel.app, deployment
  `dpl_Fs4P2v2LiwCh8rYqbPqFXLjTZ5JP`, merge `7ce2f6d`, sw
  `nexus-shell-v42-message-tools-Kq7Tb3Nz.js`.
- **Gates:** `npm test` 509 cases with one skipped, lint clean, `tsc` clean,
  `next build` clean.
- **Env present in production:** `VERCEL_TOKEN`, `GITHUB_OAUTH_CLIENT_ID`,
  `GITHUB_OAUTH_CLIENT_SECRET`, `NEXUS_ACCESS_KEY`, `ARENA_API_KEY`.
  **Absent:** `FAL_KEY`, `OPENAI_API_KEY`, `TAVILY_API_KEY`, `DATABASE_URL`,
  `NEON_CONNECTION_STRING`, `NEXUS_SESSION_SECRET`, `NEXUS_APPROVAL_SECRET`.

Already done, listed so nobody re-does it: message editing with thread truncation
and context trim; history capped at five with a More section; arm-then-delete per
chat; quiz confetti on a clean sweep only; quiz banner copy; edit back-fill on
restore (`pgHydrateEdit`).

---

## 2. Workstream A — verification debt (highest leverage, do first)

Every UI promise in this repo is currently proven by string-matching the shell
file. That is how a regression ships silently.

**A1. Boot the shell in a DOM harness.** (M) — *open; attempted and not shipped.*
- New `tests/shell-dom.test.mjs` using `linkedom` (already a devDependency, used by
  `tests/widgets-dom.test.mjs`). Load `public/liquid-glass.html`, strip the
  `<script type="module">` imports that need network, evaluate the two inline
  scripts in a fake window with stubs for `matchMedia`, `ResizeObserver`,
  `requestAnimationFrame`, `getBoundingClientRect`, `localStorage`,
  `sessionStorage`.
- First tests: composer submit calls `converse`; `pgCommitEdit` removes nodes and
  trims `pgMsgs`; history renders exactly 5 rows and a `data-more` button for 9
  chats; a `data-del` first tap arms and second tap deletes and re-saves.
- Acceptance: those four behaviours fail if the corresponding code is reverted,
  proven by temporarily reverting in a scratch commit.
- Status: **not done.** The shell's two inline scripts expect real layout
  (`getBoundingClientRect` with non-zero boxes), canvas contexts and a boot
  sequence of observer/CSS registrations. linkedom has none of those, so a
  harness that "boots" would stub away exactly the parts the four acceptance
  behaviours depend on — a test that proves nothing. Same blocker as A2: it
  needs a real browser.

**A2. Real browser pass in CI.** (M)
- Add `.github/workflows/ci.yml` (there is no CI today): `npm ci`, the four gates
  on every PR.
- Add a second, optional workflow with Playwright (`npx playwright install
  chromium`) that serves `next build && next start` and drives: send a message,
  edit it, delete a chat, answer a quiz perfectly (assert
  `.nxw-perfect`), open the history pane. Cache the browser. Tolerate no-network
  by stubbing `/api/chat` with `page.route`.
- Acceptance: workflow green on a PR that touches the shell; failure screenshot
  artifact uploaded on red.

**A3. Eval harness is unrunnable in CI.** (S) — shipped as `npm run eval:dry`.
- `npm run eval` needs `.env.local` and live models. Add `--dry` mode that runs
  the prompt fixtures against a stub model, so prompt regressions (doctrine,
  widget contract, disabled-tool notes) can be caught without spend.
- Done: `evals/prompt-fixtures.mjs` checks nine things with no network, model or
  key — doctrine length and honesty, catalogue-to-protocol parity (37 types,
  generated), the native limits the doctrine promises, the named canvas gaps, a
  normaliser for every catalogue entry, disabled tools naming their env var, the
  guardrail sentences, and that the prompt never names a tool the registry
  lacks. `tests/prompt-fixtures.test.mjs` runs the same list, so CI and the CLI
  cannot disagree.

---

## 3. Workstream B — the visual doctrine's missing natives

The doctrine (`src/lib/visual-doctrine.mjs`) already promises these as *canvas*
work, and `src/lib/widget-prompt.mjs` routes them to `miniapp`. Each native below
removes a routing rule and a failure mode.

For **all** of B, the contract is the same: schema in
`public/widgets-schema.mjs` (`WIDGET_NAMES`, a `normalize*` validator with hard
caps), renderer `R.<name>` in `public/widgets.mjs` returning real nodes, a fixture
in `tests/widget-fixtures.mjs`, assertions in `tests/widgets-dom.test.mjs`, a
prompt line in `src/lib/widget-prompt.mjs`, a gallery entry (`/widgets.html`), a
doctrine sentence, and `docs/MAP.md` §4.5 updated. Plain marks only.

- [x] **B1. `dashboard` widget.** (L) — shipped: 6 KPI cards, trend sparkline, table; deltas only against a stated baseline. KPI cards (label, value, delta with direction
  and a stated baseline), one trend sparkline reusing `charts.mjs` internals, one
  compact table. No iframe. Caps: 6 KPIs, 4 series, 60 points, 8 table rows.
  Acceptance: renders with 0 and with max data; deltas never invent a baseline
  (the field is required or shown as "no baseline").
- [x] **B2. `flowchart` / `architecture` widget.** (L) — shipped as `flowchart` (architecture sketches still go to a canvas). Nodes with shape (rect,
  rounded, decision diamond, cylinder), directional edges with labels, layered
  auto-layout (tallest-path layering, no library), orthogonal connectors with
  arrowheads, cycle handling that does not stack nodes. Caps: 40 nodes, 80 edges.
  Acceptance: 2-node and 40-node graphs both lay out inside the card; a cycle
  still renders; edges never cross a node box (assert by bounding-box maths).
  Done: layers are longest-path with back edges found first, so a cycle is drawn
  back along a bottom channel; every edge runs through the gutters between
  columns. The crossing test walks all 7 fixture edges × 6 boxes and the 40-node
  graph's boxes for overlap — a bypass that clips a box fails it.
- [x] **B3. Sortable + filterable table.** (M) — shipped: sort moves `<tr>` nodes (no lost edits), filter + visible totals + CSV parity + empty state. Extend `R.sheet` rather than adding a
  new type: click a header to sort (asc → desc → off, stable, numeric-aware),
  a filter box per table, thousands-safe rendering, CSV export keeps the current
  view order. Keep the existing editable cells and totals. Acceptance: sorting a
  mixed numeric/text column, filtering to zero rows (empty state, not a blank
  box), and export order matches the screen.
- [x] **B4. Reactive calculator.** (L) — shipped: 12 inputs / 8 outputs / 8 bars, recursive-descent evaluator (no eval), "—" on anything unparseable. Inputs (number, slider, select, toggle) →
  outputs and one chart recompute on input, all client-side, no model turn.
  Caps: 12 inputs, 8 outputs, 1 chart. Acceptance: changing an input moves a
  displayed output and the chart with no `send()`; formula evaluation is a closed
  expression parser, never `eval`/`new Function`.
- [x] **B5. Horizontal bar chart kind.** (S) — shipped: 21 kinds, ranked rows, trimmed labels with full tooltips, stacked series. `hbar` in `CHART_KINDS`
  (`public/charts.mjs`), long category labels on the left with ellipsis and a
  title tooltip, sorted-descending default, same palette/surface handling.
  Acceptance: 12 long labels stay legible; palette and `surface:"light"` parity
  with `bar`.
- [x] **B6. Map pan/zoom.** (M) — shipped. Today `R.map` is a fixed projected SVG with OSM links.
  Add pointer drag, wheel/pinch zoom with a sane clamp, a reset control, and
  label collision thinning at low zoom. No basemap tiles (no network dependency,
  no tile licence problem) — keep the schematic ground. Acceptance: drag and
  zoom change the viewBox only; labels thin out; reset restores exactly.
  Done: drag, wheel and two-pointer pinch move the `viewBox` (no transforms),
  clamped to 1×–7× and a little overscan; reset returns to `0.0 0.0 420.0 210.0`
  exactly; labels are placed greedily in screen space (8 clustered points show 5
  at full view, all 8 zoomed in). Still no tiles.
- [x] **B7. `R.compare` parity.** (S) — shipped: column sort + difference underline. `compare` is static while `sheet` is editable;
  give it sortable rows and a diff-highlight for cells that differ between
  columns. Acceptance: sort + highlight, no layout break at 2 or 6 columns.

---

## 4. Workstream C — identity and multi-user

Blocked in practice by one owner action (`DATABASE_URL`), but the code can land
dormant first, exactly as GitHub did.

- [~] **C1. Google sign-in, dormant.** (L) — shipped dormantly; live sign-in needs the Google client (§12). New `src/lib/google-oauth.mjs` modelled on
  `src/lib/github-oauth.mjs` (state cookie, PKCE, code exchange, userinfo,
  AES-256-GCM cookie helpers reused). Routes `src/pages/api/auth/google/connect.js`
  and `.../callback.js`, redirect URI
  `${origin}/api/auth/google/callback`. Migration in `src/lib/db.mjs`: add
  `google_id text unique`, `email text`, `email_verified boolean` to
  `nexus_users`, make `github_id` nullable, add a unique index on lower(email).
  Linking rule: same verified email joins one account; a conflicting verified
  email on two providers refuses with a clear message rather than merging
  silently. UI: a second button beside GitHub in the Connect panel account box.
  Acceptance: with no `GOOGLE_CLIENT_ID` the button is absent and `/api/auth/google/*`
  answers 503 with the env var named; with keys and a DB a signed-out visitor can
  sign in, appears in `/api/auth/me`, and can sign out.
  Done: `src/lib/google-oauth.mjs` (OIDC authorization-code + PKCE, signed
  session-bound state, userinfo), `POST /api/auth/google/connect` and
  `GET /api/auth/google/callback`, `upsertGoogleUser` with the verified-email
  linking rule and a readable refusal on conflict, and a migration that makes
  `github_id`/`login` nullable, adds `google_id`/`email`/`email_verified` and a
  unique index on `lower(email)`. The Connect panel grew the account box the
  feature needs: accounts off names `DATABASE_URL`, signed out shows only the
  providers the server actually has, signed in shows who and through which
  providers with a sign-out. `/api/auth/me` reports `signIn {github, google}`.
  Proven dormant: both routes answer 503 naming the exact variables, the button
  is absent when the provider is not configured, and the callback refuses a
  state that is not the cookie's.
  Open: a real sign-in cannot be tried without `GOOGLE_CLIENT_ID` /
  `GOOGLE_CLIENT_SECRET` (and `DATABASE_URL`), so the live half is untested.
- **C2. Sign-in replaces the shared key.** (M, needs a decision) Keep
  `NEXUS_ACCESS_KEY` as owner break-glass (a header that maps to the owner
  account), and let account sessions through `allowed()` in `src/lib/access.mjs`.
  Every API route's spend protection must stay: an unauthenticated stranger must
  get 401, never a model call. Acceptance: matrix test over all routes ×
  {no auth, bad key, good key, session cookie} proving 401/503/200 as designed.
- **C3. Workspace sync.** (L) `nexus_workspaces` exists; nothing serves it. Add
  `src/pages/api/workspace/index.js` (GET list, PUT one, DELETE one) behind the
  session, mirroring the shell's existing incremental save so a chat opened on a
  phone appears on a laptop. Caps: 50 workspaces, 400 KB each, last-write-wins
  with a version column, server rejects unknown fields. Client:
  `pgSaveConvo`/`pgRestoreConvo` write-through when signed in, degrade silently
  to local storage otherwise. Acceptance: two fake clients see each other's
  saves; a stale version is rejected with a conflict the client resolves.
- **C4. Per-connector OAuth for the other nine.** (L, one platform at a time)
  Vercel, Netlify, GitLab, Hugging Face, Supabase, Neon, Cloudflare, Sentry,
  Render. Today: vault paste or owner env. Start with Vercel and Hugging Face,
  which have tolerable OAuth. Each one: provider module, routes, vault write on
  success, panel button, docs. Acceptance: connect → the connector's tools work
  with no pasted token → disconnect revokes local access.

---

## 5. Workstream D — media and models (mostly key-blocked)

- **D1. Media UX once `FAL_KEY` exists.** (S/M) Jobs are queued and polled
  (`src/lib/media.mjs`); confirm the Files panel shows progress for a queued
  job, names the model and duration, and that a video artifact plays inline with
  a download link (`public/nexus.js:1606` already maps `kind === "video"`).
  Add a spent-guard: video generation always asks for confirmation first.
- **D2. Image edit / upscale / variation** on an existing file in the Files panel
  (Fal has the endpoints; the tool layer does not). Gate behind the same key.
- **D3. Model tiers.** (M, needs a decision) Map Arena models to a tier so Free
  gets light models and paid gets the heavy ones; `capabilities()` and the model
  picker both read the same table. No price claims until the owner shares Arena
  pricing.

---

## 6. Workstream E — billing and metering (needs decisions, code can start)

- **E1. Usage metering.** (L) Record per-turn token/cost estimates per account in
  Postgres (`nexus_usage`), charge against a pool, expose `/api/account/usage`.
  Estimates must be labelled as estimates in the UI. No fabricated numbers: if
  the provider does not return usage, store `null` and say so.
- **E2. Free-tier caps.** (M) Daily caps enforced server-side in `limited()`'s
  neighbourhood, with a clear 429 body the shell renders as a readable message.
- **E3. Paywall UX.** (M) Locked models and connectors on Free with an honest
  upgrade page; no fake "only 2 left" urgency.
- **E4. Billing provider.** (L) After the owner picks Razorpay and/or Stripe:
  checkout, webhook (signature-verified, idempotent), entitlement flip, and a
  refund/grace policy implemented, not just described.

---

## 7. Workstream F — reliability, security, ops

- [x] **F1. Shared rate limiter.** (M) — shipped, with the fallback stated. `limited()` in `src/lib/http.mjs` uses a
  per-instance in-memory `Map` (`const buckets = new Map()`), so limits reset on
  deploy and are not shared across regions. Move to a Postgres or Upstash-backed
  counter when `DATABASE_URL` exists, and make the fallback explicit in the docs.
  Done: one fixed-window counter in `nexus_rate_limits` (upsert, `count` and
  `reset_at` in a single statement) when the database exists; the Map stays as
  the documented fallback when it does not, and a database error degrades to
  that fallback instead of failing the request. `limited()` is now async and
  every call site awaits it. The database is imported lazily so routes that
  never touch accounts do not pay for `pg`.
- [x] **F2. Approval store durability.** (M) — single-use is durable; pending intents are honestly ephemeral. `approvalStore` in
  `src/lib/connectors.mjs:1664` is in-memory, single-use. A user who approves and
  lands on another instance gets "approval not found". Persist approvals (hashed
  id, single-use, short TTL) when a DB exists; keep in-memory otherwise.
  Done: the normal path was already cross-instance (an HMAC-signed token carrying
  the exact intent), so the gap was that its used-id `Set` was per instance — a
  token could be replayed on another instance, or after a deploy, inside its five
  minutes. `claimApprovalUse()` now inserts the `jti` into `nexus_approval_uses`
  with `ON CONFLICT DO NOTHING` and treats "no row returned" as already used, so
  the claim is atomic and happens before any executor runs. No database → the
  `Set` stays and is the documented fallback; a database error degrades to it with
  a log line. The oversized-intent in-memory path (`approvalStore`) still cannot
  survive an instance, and still fails loudly on approve and honestly on reject,
  because a closure cannot be serialised — that trade-off is now written down
  instead of implied.
- [~] **F3. Structured errors and dogfooding.** (M) — envelope shipped, dogfooding still key-blocked. A single error envelope with a
  request id across routes, and — once a Sentry token exists — Nexus reporting its
  own production errors.
  Done: `src/lib/errors.mjs` gives every route `withErrors` (all 24 API routes
  are wrapped, pinned by a test), `X-Request-Id` on every response (a sane
  client id is echoed, junk is replaced), one body shape `{error, code,
  requestId}`, safe errors keeping their status and wording, unexpected throws
  answered with a plain sentence and logged under the same id, and streams that
  have already started being ended rather than overwritten. Rate-limit and
  origin rejections use the same envelope, and the shell shows a short `ref …`
  so a person can quote it.
  Open: Nexus reporting its own production errors needs a Sentry token (§A).
- [x] **F4. Backup/export.** (S) — shipped. An export of local history (JSON) from the shell, so
  a cleared browser is not a lost workspace until C3 lands.
  Done: `Export JSON` in the history pane, payload from a pure
  `pgExportPayload()` (id, time, title, pinned, turns, saved markup), honest
  count of what is stored on this device, console fallback if the download is
  blocked.

---

## 8. Workstream G — repo hygiene

- [x] **G1. Automate the sw bump.** (S) — shipped: `npm run sw:bump`, `npm run sw:check`, and `tests/sw-version.test.mjs` keeps the token and its pins in step. One script that rewrites the token and the
  four assertions together (`npm run sw:bump -- slug`), so a shell change cannot
  half-ship. Add a test that the token in `public/sw.js` matches every assertion
  (that test is what makes the automation safe).
- [x] **G2. Docs truth pass.** (S) — done. `docs/PENDING.md` section letters are out of order
  (K before J); the "Explicitly NOT pending" list has drifted; `docs/MAP.md` §4.5
  numbers collide with §5. Fold this file's ticks into both.
  Applied: J precedes K, §4.5 is retitled so it no longer collides with §5, the
  widget count reads 37 in both files, the chart list reads 21 with `hbar` and
  no longer claims gradient sheen or a coloured glow (drift from the plain-charts
  decision), and "Explicitly NOT pending" lists what actually shipped.
- [x] **G3. `docs/DELIVERY_MANIFEST.txt` regeneration.** (S) — done: `npm run deliver` exists;
  run it after any file add/remove and confirm the manifest is current.
  Regenerated after this batch's file adds (222 app files, 72 binaries verified).
- **G4. Widget persistence decision.** (S, needs a decision) Today widgets are
  session-only and the transcript keeps prose. With C3 in place, decide whether
  widget state rides along or stays ephemeral; write the answer down.

---

## 9. Workstream H — product polish worth doing

- [x] **H1. Chat list controls.** (S) — shipped: search over titles and recent turns, inline rename, pin above the fold. History gained delete; it still has no search,
  rename or pin. Search over titles and first user line, rename inline, pin to
  the top of the five.
- [x] **H2. Message-level completeness.** (M) — shipped. Editing truncates after the edited
  message (correct, ChatGPT-like). Missing: copy on a user bubble, "regenerate
  from here", and keyboard-only edit (the pencil is in the tab order; verify with
  the A2 harness).
  Done: one rail holds edit, copy and regenerate; copy writes the raw text, not
  the rendered chips; regenerate cuts at that message and resends the same text
  through the same `pgCutAfter` the editor uses. The rail is `<button>`s in the
  tab order, anchored to `right:calc(100% + 6px)` so it never covers the text.
- [x] **H3. Accessibility audit.** (M) — mostly shipped, one gap noted. Focus trap and restore for every sheet, `aria`
  on the history rows and the More control, `aria-live` for score reveals, and a
  reduced-motion pass that covers the quiz confetti, the lava button and the
  drop animations.
  Done: Tab is trapped in the open sheet, focus enters on open and returns to the
  trigger on close; history rows, rename/pin/delete and More already carried
  labels; the quiz score banner is `role="status" aria-live="polite"`; reduced
  motion was already honoured by confetti, the lava button, the wait hairline
  and the sheet springs (asserted by the existing CSS tests).
  Gap: a screen-reader pass has never been run on real hardware — every claim
  here is markup and event wiring, not an assistive-technology test.
- [x] **H4. Slow-network honesty.** (S) — shipped. The waiting capsule already avoids fake
  progress; add a real elapsed timer and a "still working" line after 20 s, and
  make the stop button's effect visible within one frame.
  Done: the timer was already real; the 20-second copy now names the number and
  the way out, `data-slow` marks it, and `pgStop` clears the run state, rewrites
  the waiting line and resets the send button synchronously before it aborts.

---

## 10. Order of work

1. **Sprint 1 (verification):** A1, A2, A3, G1. Nothing else is trustworthy until
   the UI has a real test path and the sw bump cannot be forgotten.
2. **Sprint 2 (visual natives):** B5, B7, B3, B4, B1, B2, B6 — cheapest first,
   each removing one doctrine routing rule.
3. **Sprint 3 (identity):** C1 dormant, F1, F2, F4. Then, once the owner sets
   `DATABASE_URL` and `NEXUS_SESSION_SECRET`, C2 and C3, verified live.
4. **Sprint 4 (spend):** D1, D3, E1, E2, E3 — code ready, switched on only when
   keys and decisions arrive.
5. **Sprint 5 (polish):** H1–H4, G2–G4, C4 one connector at a time.

---

## 11. Definition of done (every item)

- Behaviour implemented, with the smallest surface that does it.
- Tests added that fail on revert; fixture added for any new widget.
- Four gates green; sw bumped if a shell asset changed.
- `docs/MAP.md` behaviour note; `docs/PENDING.md` ticked; this file ticked.
- PR body: what changed, how it was verified, what is *not* verified.
- Merged, deployed, prod sw token confirmed, one-line report to the owner that
  separates "verified" from "believed".

---

## 12. Owner-blocked (do not wait, do not ask twice)

| Item | Owner action | Unblocks |
|---|---|---|
| Image + video | `FAL_KEY` in Vercel Prod | D1, D2 |
| Speech, Whisper, image fallback | `OPENAI_API_KEY` | G section of PENDING |
| Better search | `TAVILY_API_KEY` (or Exa/Firecrawl) | search quality |
| Accounts, vault, sync | `DATABASE_URL` or `NEON_CONNECTION_STRING` | C1 live, C2, C3, E1, F1, F2 |
| Cookie + vault crypto | `NEXUS_SESSION_SECRET` (set before any vault writes) | C1 live, vault |
| Approval signing | `NEXUS_APPROVAL_SECRET` | tamper-evident approvals |
| Google sign-in | Google Cloud OAuth client (Web) + `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, redirect `${prod}/api/auth/google/callback` | C1 live |
| Auto-deploy | Reconnect the Vercel Git integration | removes the manual deploy step |
| Commercial use | Vercel Pro before charging | E4 |
| Pricing | Final tiers, Arena price list, payment provider, refund policy | E1–E4 |

---

## 13. Explicitly not on my side

- **Computer use** (screen, mouse, keyboard): needs a VM worker, impossible on
  Vercel serverless. Listed as a decision, not a task.
- **Basemap map tiles**: licence and network dependency; the schematic ground
  stays until the owner wants tiles and names a provider.
- **Fabricated anything**: no invented prices, citations, statistics, baselines
  or capability claims. If a number is not from a tool result or a fetched page,
  it does not go in the UI.
