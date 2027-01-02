# Nexus — the whole map

Everything that exists in this repo today, in one place. Counts are from the
code, not from memory: `toolDiagnostics()` for tools, `WIDGET_NAMES` for
widgets, the route tree for the API.

---

## 1. Graph

```mermaid
graph TB
  subgraph Surfaces["What people load"]
    LQ["/ — liquid-glass UI<br/>drops · lens · WebGL refraction"]
    CL["/workspace — classic React shell"]
    WG["/widgets.html — 34-widget gallery"]
    AV["/artifact.html — shared artifact viewer"]
    SB["/sandbox.html — isolated run target"]
    PWA["sw.js + manifest — offline shell"]
  end

  subgraph Client["Client modules (public/)"]
    CS["chat-stream.mjs<br/>NDJSON reader"]
    WS["widgets-schema.mjs<br/>fence parse + validate"]
    WR["widgets.mjs<br/>34 DOM renderers"]
    CHART["charts.mjs<br/>20 chart kinds · palettes<br/>tap-to-fullscreen"]
    AR["artifact-render.mjs<br/>kind · markdown · share codec"]
    MA["mcp-apps.mjs<br/>MCP app host + artwork port"]
    ZB["zip-browser.mjs · archive-*.mjs<br/>ZIP in, repo out"]
  end

  subgraph API["API routes (src/pages/api)"]
    CH["/api/guest/chat<br/>streaming turns, run resume"]
    UP["/api/guest/upload · media · models"]
    RN["/api/runs/:id · /cancel · /events"]
    AU["/api/auth/me · tokens · autoapprove<br/>github/connect · logout · delete-account"]
    CN["/api/connectors/status · approve<br/>github/connect · callback · disconnect"]
    TB["/api/tools/bridge · proxy/:id · web · metrics"]
    CV["/api/convert/:format"]
    SS["/api/session"]
  end

  subgraph Core["Engines (src/lib)"]
    PROMPT["prompt.mjs + widget-prompt.mjs<br/>system contract, fence catalogue"]
    TOOLS["tools.mjs — registry of 55"]
    RUN["runs.mjs — durable runs, resume"]
    ART["artifacts.mjs — files, zips, regex"]
    FIL["files.mjs · convert.mjs · python.mjs"]
    WEB["web.mjs — search + fetch"]
    MED["media.mjs — image / video / speech"]
    CON["connectors.mjs — 10 providers"]
    MCP["tool-bridge.mjs — MCP servers"]
    ACC["accounts.mjs · access.mjs<br/>sessions, vault, approvals"]
  end

  subgraph Tools["55 tools"]
    T1["Web — 2"]
    T2["Files & artifacts — 4"]
    T3["GitHub — 13"]
    T4["Deploy & data — 20<br/>Vercel · Netlify · GitLab · Supabase · Neon<br/>Cloudflare · Sentry · Render · HF"]
    T5["Media & docs — 5<br/>image · video · speech · document"]
    T6["Code — run_code (+ archive variant)"]
    T7["Pattern — regex_test"]
  end

  LQ --> CS & WS & AR & MA
  CL --> WS & AR
  WG --> WR
  WR --> CHART
  CS --> CH
  LQ --> UP & RN & AU & CN
  CH --> RUN --> TOOLS
  TOOLS --> T1 & T2 & T3 & T4 & T5 & T6 & T7
  T2 --> ART
  T4 --> CON
  MCP --> TB
  TB --> CON
  CV --> FIL
  PROMPT -.->|"nexus-widget fences"| CH
  WS --> WR
  ART --> AR --> AV
```

---

## 2. Tools — 55 in the registry

**Live with today's production env (21):**

| Group | Tools |
|---|---|
| Web | `web_search`, `fetch_url`, `fetch_file` |
| Files & artifacts | `create_file`, `edit_file`, `create_zip`, `regex_test` |
| GitHub | `list_github_releases`, `get_github_repo`, `get_github_file`, `list_github_branches`, `list_github_commits`, `list_github_issues`, `list_github_pull_requests`, `search_github_repositories`, `create_github_repo`, `create_github_issue`, `fork_github_repo`, `commit_to_github`, `commit_zip_to_github` |
| Code | `run_code` (Python, stdlib; full wheels when `npm run setup:python` has run) |

**Built, waiting on a key or token (34):**

| Provider | Tools | Needs |
|---|---|---|
| Vercel | `deploy_to_vercel`, `list_vercel_projects`, `list_vercel_deployments`, `get_vercel_deployment` | `VERCEL_TOKEN` |
| Netlify | `deploy_to_netlify`, `list_netlify_sites`, `list_netlify_deploys` | `NETLIFY_AUTH_TOKEN` |
| GitLab | `list_gitlab_projects`, `create_gitlab_project`, `commit_to_gitlab`, `get_gitlab_project`, `list_gitlab_issues` | `GITLAB_TOKEN` |
| Supabase | `supabase_query`, `supabase_insert`, `supabase_list_tables`, `supabase_list_storage_buckets` | URL + service key |
| Neon | `neon_sql`, `neon_list_tables` | `NEON_CONNECTION_STRING` |
| Cloudflare | `cloudflare_list_zones`, `cloudflare_list_dns`, `cloudflare_upsert_dns` | `CLOUDFLARE_API_TOKEN` |
| Sentry | `sentry_list_issues`, `sentry_get_issue`, `sentry_resolve_issue` | token + org |
| Render | `deploy_to_render`, `list_render_services`, `list_render_deploys` | `RENDER_API_TOKEN` |
| Hugging Face | `hf_search`, `hf_get_repo_info`, `hf_create_repo` | `HUGGINGFACE_TOKEN` |
| Media | `generate_image`, `generate_video`, `text_to_speech` | `FAL_KEY` / `OPENAI_API_KEY` |
| Documents | `create_document` | `NEXUS_DOCUMENTS=1` |

Any of these can also be switched on per session by pasting the token in the
Connectors panel (tab-only, never stored server-side unless you sign in).

---

## 3. Connectors — 10 providers + MCP

`github` · `vercel` · `netlify` · `gitlab` · `supabase` · `neon` · `cloudflare` ·
`sentry` · `render` · `huggingface`, plus **any MCP server** over
`/api/tools/bridge` (discovery of tools/prompts/resources, `ui://` apps mounted
in a sandboxed frame).

Safety: writes raise an approval card, per-connector auto-approve is locked
until connected, `neon_sql` always asks, ZIP→repo skips `.env`/keys and lists
what it will commit.

---

## 4. Artifacts

- **Canvas** (`#pgc`): live preview in a sandboxed iframe (no `allow-same-origin`),
  code view, up to 6 versions per file, highlight-text → "edit selection",
  download with the real mime, base64 wire payloads decoded before display.
- **Share links**: `#a=` fragment, deflate + base64url, ≤120 KB, open in
  `/artifact.html` with no storage and no expiry.
- **Files**: generated files persist in the browser, come back for follow-ups,
  and reach the model as text (not base64).

### Conversations survive a reload

`pgSaveConvo()` stores the thread markup in
`localStorage['nexus-premium-history-v1']` (50 chats, last 14 turns of context).
Every widget carries its own spec in `data-nxw-spec`, so the saved copy drops
widget markup (`pgPackHtml()` — cheap, and cut between tags) and
`pgReviveWidgets()` rebuilds the real widget on restore: canvases alive, charts
drawn at today's width and palette, expand working. Restoring markup alone gives
a photograph — that is what used to make charts come back black or gone.
`pgRestoreConvo()` is the one restore path (history pane, scroll-back pill, boot):
it re-renders from specs and renames chart ids (`freshChartIds()`) so a restored
`<defs>` can never collide with a fresh render. On boot `pgResumeLast()` picks the
last chat back up — unless it is over a week old, or the person tapped New chat
(`sessionStorage['nxFresh']`).

### Chat controls — edit, delete, five then More

A sent message is not frozen. Every `.user` bubble carries its plain text in
`data-text` and a pencil (`data-edit`) on its left; tapping it loads the text into
the composer and shows `#editbar` ("Everything after it will be replaced"). Send
runs `pgCommitEdit()` first, which drops the edited bubble and everything after it
from the thread **and** slices `pgMsgs` at the same index, so the new turn
continues the shortened chat instead of talking past it. Cancel empties the
composer. Bubbles saved before the pencil existed are back-filled by
`pgHydrateEdit()` on restore.

The history pane lists the five newest chats (`PG_HISTORY_SHOWN`); anything older
sits behind a More button that flips `pgHistoryAll` and folds away again when the
list shrinks. Each row has a trash button that arms on the first tap (red,
2.8 s) and deletes on the second — re-saving `localStorage` and re-rendering —
so a mis-tap cannot lose a chat. Deleting is separate from opening: the row and
the trash are siblings inside `.hrow`, never nested buttons.

Three more controls sit beside the trash, quietly (they fade in on hover, stay
visible on touch): **rename** turns the title into an input in place — Enter or
blur saves, Escape abandons, capped at 60 characters; **pin** floats a chat above
the five-row fold under a "Pinned" heading with a cyan edge marker and persists in
the stored object; **search** matches titles and the last fourteen saved turns,
shows every match rather than the five, reports "N matches" and says so when
nothing matches. A search or an expanded list belongs to one visit —
`closeSheet()` clears both, so reopening the drawer never looks like the chats
went missing.

---

## 4.5 Quiz scoring — the perfect case

`quizBody(spec, onPerfect)` scores locally and, when the last answer lands on a
clean sweep (`score === questions.length`), calls `onPerfect` →
`perfectConfetti(card)` in `public/widgets.mjs`. That draws ~180 flat palette
rectangles on a canvas laid over the card, gravity for 2.6 s, then removes the
canvas. It is one shot per mount, `aria-hidden`, skipped entirely under
`prefers-reduced-motion` or when the card has no measured box — and the banner
still says "Perfect — every answer correct." so the result never depends on the
animation. Any wrong answer gets the recap and no confetti.

**Sign-in, two providers, dormant by default.** `src/lib/google-oauth.mjs` is a
plain OIDC authorization-code flow with PKCE: the browser gets a signed,
session-bound state cookie and a verifier, the callback refuses anything that is
not both, and the profile comes from the userinfo endpoint. Accounts live in
`nexus_users`, which now allows a Google-only row (`github_id` and `login` are
nullable, `google_id`/`email`/`email_verified` added, unique index on
`lower(email)`). The linking rule is stated rather than guessed: a verified email
joins the existing account for that address; a conflicting Google id or an
unverified email refuses with a sentence. The Connect panel's account box has
three states and no dead controls — accounts off (it names `DATABASE_URL`),
signed out (one button per configured provider, from `/api/auth/me`'s `signIn`),
signed in (name, providers, sign out).

**Approvals are single-use across instances.** A write confirmation is a signed
token carrying the exact intent, so the approve click works on any instance; the
`jti` is now claimed in `nexus_approval_uses` (insert-or-conflict, checked before
the executor runs) so it is single-use across instances and deploys too, not just
inside one process. Pending confirmations backed by a closure (`approvalStore`,
only for over-3.5 MB intents) still die with their instance, which is why approve
refuses loudly and reject answers honestly instead of pretending.

**Rate limits are counted once.** `limited()` keeps a fixed-window counter in
`nexus_rate_limits` when the accounts database exists — one upsert that resets
or increments, shared across instances and surviving a deploy — and falls back
to the per-process `Map` when it does not. A database error degrades to the
fallback rather than failing the request, because a limiter that breaks the
route it protects is worse than a weaker limiter. The ceilings stay single-
sourced: 30 per minute, 120 for media.

**Provider failures say which one they are.** An upstream error used to become
the same sentence for every cause ("check model access"), which was
unactionable and often wrong. `providerFailure()` in `src/lib/core.mjs` now
classifies on the provider's own text and code into three outcomes with their own
advice — the chat outgrew the model's context window, the model is not available
to this deployment's key, or the provider fell over — while known statuses keep
`arenaMessage()`'s existing wording. The provider's sentence is used for the
decision but never echoed or logged (it can quote the request back); its stable
enum (`context_length_exceeded`) rides on the error and lands in the route's
single `chat_failure` line, so a failure can be identified from the logs. A chat
that outgrew the window is no longer fatal at all: `trimHistory()` drops the
oldest whole turns — never splitting an assistant tool call from its results —
and retries once with a note telling the model what was dropped.

**The access password can come off, deliberately.** Production used to refuse
to run without `NEXUS_ACCESS_KEY`: every API route answered 503, because those
routes spend provider credits. That stays the default, and `NEXUS_PUBLIC=1` is
the one way to remove the gate on purpose — it accepts every request without a
`WWW-Authenticate` challenge and logs one `access_open` line per process, so an
open deployment is visible rather than silent. Deleting the key alone still
fails closed, which is why "just remove the password" needed a switch and not a
missing variable.

**A cut response asks for more before asking for less.** Every request is
clamped to `OUTPUT_CAP` (4,000 output tokens) and a response that stops there
with a half-written `create_file` used to go straight to "try a smaller or
simpler version". That advice was Nexus's own clamp talking: the same API given
a larger budget by another client finishes the task. A cut tool call now probes
once for a doubled budget (up to `RAISED_OUTPUT_CAP`, 16,000) and says so in the
status line; if the provider refuses, `budgetFailure()` reads its stated maximum
and the retry continues at that cap with the model told the real number. Only
then does the turn ask for something smaller — and a file already delivered is
never re-asked for at all, it just closes politely.

**An attached file arrives whole, and a cut is stated.** Three separate silent
truncations used to sit between a file and the model: the shell sent the first
12,000 characters of every attachment and said nothing (`pgAttachedBlock`), a
locally-read text file was clipped to its first 250 lines (`loadedSection`), and
a server-read file over 12,000 characters became six unlabelled excerpts of its
head (`retrieve`). The model then answered as if it had read the file. One
message may hold 44,000 characters, so that is the budget: a file up to that size
is sent whole; anything longer is sent head-first with the exact character range
that was left out, plus excerpts labelled with the characters they came from.
Asking for the missing range is answered — the shell re-reads the file with the
prompt, and `retrieve` honours `characters A-B` and `lines A-B` requests — and
the line/character counts in each header are the file's own, so "I only saw the
first few lines" is now something the model can name and you can check.

**One error envelope.** `src/lib/errors.mjs` owns failures. Every API route is
wrapped in `withErrors`, which puts `X-Request-Id` on the response (echoing a
sane client id, minting one otherwise), answers in `{error, code, requestId}`,
keeps a safe error's status and wording, and turns an unexpected throw into
"Something went wrong on our side." while the real message and stack go to the
log under the same id. A response that has already started streaming is ended,
never overwritten with JSON. Rate limits and bad-origin rejections use the same
envelope, and the shell surfaces a short `ref …` so the person can quote it.

**Messages carry a rail now.** Every sent bubble has three plain buttons on a
rail that hangs off its own edge: edit (as before), copy, and regenerate from
here. Regenerate and edit share one truncation routine (`pgCutAfter`), so they
cannot drift, and a regeneration resends the same text instead of inventing a
variant. The rail is real buttons in the tab order — no divs pretending, no
`tabindex="-1"` escape hatch.

**Waiting tells the time.** The capsule already counted real seconds; past 20 s
it now says so plainly and offers the stop ("Tap stop if you need this back"),
and stopping flips the send button and the waiting line to "Stopping now…"
*before* the fetch abort is issued, because an aborted fetch can take a while to
reject. A `data-slow` flag marks the state, so the transition is testable.

**History can leave the browser.** The drawer lists how many chats are stored on
this device and offers `Export JSON` — the payload is built by a pure
`pgExportPayload()` (id, time, title, pin, turns, saved markup) so a cleared
browser is no longer a lost workspace. Download failures fall back to logging
the JSON rather than pretending it saved.

**Sheets keep focus.** Tab inside an open sheet cycles its own controls instead
of walking into the page behind it, focus moves into the sheet when it opens and
returns to the button that opened it on close, and a quiz score is announced
(`role="status" aria-live="polite"`) rather than only drawn.

**`flowchart`** is the diagram native: nodes carry a shape (rounded, rect,
decision diamond, cylinder) and edges are directed and labelled. Layout is
longest-path layering with cycles detected first, so a loop is drawn back along
a bottom channel instead of hanging the layout; edges leave and enter through
the gutters between columns and never cross a box. Caps: 40 nodes, 80 edges.
Every shape carries `data-x/y/w/h`, so geometry is checkable without parsing
paths. **`map`** is no longer a fixed picture: pointer drag pans, wheel and
pinch zoom from 1× to 7× with clamps, a reset control returns to the exact
opening frame, and labels are placed greedily in screen space so a dense map
thins instead of smearing. Panning and zooming move the `viewBox` only — no
CSS transforms, no basemap tiles, no network.

Two more natives joined the set, both of which the doctrine used to route to a
miniapp. **`calculator`** takes up to twelve inputs (number, slider, select,
toggle) and recomputes up to eight outputs plus a bar breakdown on every change,
with no model turn: formulas run through a recursive-descent evaluator
(`evaluateExpression`) over `+ - * / % ^`, parentheses and a short function list —
never `eval`/`new Function`, so a formula cannot smuggle code, and anything it
cannot parse renders "—" instead of a wrong number. **`dashboard`** puts up to six
KPI cards, one trend line and a compact table in a single card; a delta is only
shown against a stated baseline, and without one the card reads "— no baseline
given" rather than implying a comparison. 37 widget types now.

Two tables grew a spine. `sheet` sorts by column (ascending → descending → as
entered, numeric-aware and stable) by moving the existing `<tr>` nodes, so a
half-typed cell is never lost; a filter box narrows rows, totals follow what is
visible ("1 of 3 rows · Cost: 20"), the CSV export matches the screen, and a
no-match filter says so instead of showing an empty frame. `compare` sorts the
same way and underlines every cell that differs from the first column, so a
two- or six-column comparison shows its disagreements instead of hiding them.

## 5. Charts — 21 kinds (`public/charts.mjs`)

line · area · bar · horizontal bar · stacked bar · pie · donut · histogram ·
scatter · bubble · box · violin · heatmap · radar · waterfall · funnel · Gantt ·
treemap · sunburst · Pareto · candlestick.

`hbar` is the shape for long category names and for a ranking: rows are sorted
largest first so the picture *is* the ranking, the label is trimmed to a gutter
sized from the longest name (never more than 44% of the width) with the whole
string in the tooltip, several series stack into one bar per row, and value
labels appear only where there is room. `barh`, `horizontal bar`, `ranking` and
`leaderboard` all fold onto it.

Two grounds, one meaning system: the app's dark glass, or **paper**
(`surface: "light"` — a paper card, slate ink and a light panel) for anything
that leaves the product. Six curated palettes: `premium` (default, cyan then
teal), `aurora`, `ember`, `tide`, `mono`, and `institutional` (muted blue, teal,
slate, amber, red — the reporting palette). Pure SVG, no dependency, offline. Plain fills in the palette colours — no glow
filters, no accent halo on the card, no moving sheen: the surface is neutral
glass and the marks are flat, so the numbers lead. Hairline glass outlines and a
smooth draw-in stay. Gradient ids (the few shapes that still need a soft fill)
carry a per-load token, and width/height are written as real pixels beside the
viewBox, so stored markup can never borrow another chart's defs or collapse
without CSS. Five curated palettes
(premium, aurora, ember, tide, mono) — a picker on the card, never arbitrary
hexes. Two compared series become a versus chart with paired colours. Tap the
plot to fill the screen; Escape, the backdrop or ✕ closes it; the numbers stay
in the table view.

### The run light and the waiting state

The composer's send button is the run indicator: an arrow at rest, and while any
work is tracked (a reply, a demo, a tool run) the arrow fades out, a stop square
arrives, and a molten bed of blurred cyan/teal/violet blobs churns underneath —
endless, until the run ends. It is driven from two places so it lights on the tap
(`pgSendRunState` inside `converse`) and mirrors tracked work from the render loop
(`pgSendBusy` on `fxState.busy`). A tap while a reply is in flight stops it
(`pgSendIntercept` → `pgStop`) instead of submitting an empty message.

While waiting, the thread shows an honest row: a travelling hairline and the real
number of seconds. It never invents a percentage, and it removes itself the moment
the first token lands. Online tool steps carry a three-bar signal capsule, not a
tank of water filling up.

## 6. Widgets — 37 types

Ask/decision: `poll` `mcq` `quiz` (+`quizfile`) `pick` `chips` `form` `rating`
`onboarding` `checkin` `goal` `booking` `products`
Study: `flashcards` `tutor` `timeline` `conceptmap` `recap`
Data: `chart` `compare` `sheet` `calculator` `dashboard` `flowchart` `map` `schedule` `diff`
Creative: `slides` `storybook` `audio` `imagevariants` `stylepicker`
Work: `miniapp` `playground` `board` `recipe` `itinerary`

Protocol: the model ends a reply with a ```` ```nexus-widget ```` fence holding
one JSON object; the fence is stripped from the prose even mid-stream and
replaced by a real interactive widget. A click becomes the user's next message.
Max 6 per reply; every field validated; `javascript:`/`data:text/html` sources
stripped; labels escaped.

---

## 6.5 Visual doctrine (`src/lib/visual-doctrine.mjs`)

`prompt()` prepends a short doctrine: pick the format from the question, design
like an analyst (title → subtitle → visual → reading → assumptions), colour
carries meaning (muted blue informational, teal positive, amber pending, red
critical), and accuracy outranks beauty — no invented statistics, citations or
coordinates, no misleading scales, illustrative data labelled as such.

It also states what the client can render, truthfully: the 20 chart kinds, the
widgets, and `miniapp`/`playground` for arbitrary interactive HTML. There is no
native dashboard, flowchart, architecture, sortable-table, calculator or
simulation widget — those are built as a miniapp — and the model is told not to
offer Mermaid, embeds or markup the client cannot draw. `tests/visual-doctrine`
keeps the prompt and the renderers in step, including that no mark is a filter
and that paper/dark really switch in CSS.

## 7. Runtimes and recovery

- Streaming NDJSON over `/api/guest/chat`, with durable runs (`/api/runs/:id`)
  so a reply keeps generating when you leave the page, and `/events` re-attaches.
- Stop cancels on the server, not just in the tab.
- Runs are mirrored to `nexus_runs` / `nexus_run_events` whenever the account
  database is configured, so a resume or a cancel works on any instance rather
  than only the one streaming the turn. The instance that is generating polls
  the shared `aborted` flag on every write and stops the turn; a write never
  clears the flag (`aborted = nexus_runs.aborted OR $n`). One flush runs per
  run at a time, so an older snapshot can never land after a newer one, and
  rows older than the 15-minute TTL are deleted (events first) on the next
  create. Without a database the store is one process's memory, and the
  shell's 15-second wait covers the gap.
- Sessions are per-browser; accounts (Phase 2) switch on with `DATABASE_URL` +
  `NEXUS_SESSION_SECRET`.
- Failed access-key logins are limited per client address (10 in 60 s, then 429
  with `Retry-After`), the lockout is checked before the password is compared,
  and `clientIP` believes the rightmost `X-Forwarded-For` entry behind
  `NEXUS_TRUST_PROXY=1` — the one the trusted proxy appended.
- A signed confirmation claims its `jti` in `nexus_approval_uses` atomically
  before the write runs; a store that refuses the claim blocks the write
  (`unrecorded`), while an unreachable database degrades to the per-instance
  set with a log line.
- Uploads stop at 4.4 MB on both sides, under Vercel's ~4.5 MB request-body
  ceiling; larger files are read in the browser up to 50 MB.

---

## 8. Nothing here is simulated

Every surface above talks to a real route, and every route to a real provider.
The two things deliberately *not* built are listed in `docs/PENDING.md`:
computer use (section J) and anything that needs a key we do not have (section G).

Tests: **644 pass / 1 skip / 0 fail** (`npm test`), plus lint, `tsc --noEmit`
and `next build` clean.
