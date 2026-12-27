# Nexus — manual test plan (premium UI at `/`)

Live: **https://upgrade-nexus-ai-assistant-1.vercel.app/** (this is the liquid-glass UI).
Classic React shell is kept at **/workspace** · widget gallery at **/widgets.html**.

Do one hard refresh (Ctrl/Cmd+Shift+R) on your first visit: an old service
worker may hand you the previous classic page for a single load.

Tick as you go. Anything failing → note the prompt, the URL, and what you saw.

---

## 0. 5-minute smoke (do this first)

- [ ] `/` loads the glass UI (drops, lens, "What are you working on?"), not the classic shell.
- [ ] Theme switch cycles three themes and the page stays readable in each.
- [ ] Type "hello, who are you?" → Send → tokens stream in, reply is coherent.
- [ ] Press Stop mid-answer → generation stops immediately, nothing hangs.
- [ ] Open the workspace drawer → History / Files / Connectors / MCP Apps / Settings each open.
- [ ] Reload the page → no console errors, layout intact.

If any of those fail, stop there and send me the screenshot — the rest builds on them.

---

## 1. Chat core

- [ ] **Streaming**: long prompt ("write 400 words on the history of tea") streams smoothly, no flicker/duplicated text.
- [ ] **Copy reply** copies the markdown-clean text (no widget JSON, no fence markers).
- [ ] **Retry** re-runs the last turn with a fresh answer instead of duplicating the message.
- [ ] **Like** reacts without a layout jump.
- [ ] **Run resume (#43/#48)**: start a long answer, switch to another tab for ~30 s, come back → the answer has kept going (not frozen, not truncated).
- [ ] **Stopping across reload**: press Stop, reload, → no ghost answer arrives afterwards.
- [ ] **Attach**: drop a PDF (or use the attach button) → it uploads, shows in Files, and "summarise this" reads the real content.
- [ ] **Image attach**: send a photo → the model describes it (vision path).
- [ ] **Voice input**: mic button → browser asks permission → your speech lands in the composer (Chrome/Safari only).

---

## 2. Interactive widgets — the newest feature (highest priority)

Widgets only appear when the answer calls for a decision / structure. Use these
exact prompts:

- [ ] `Help me choose between these three: iPhone 16, Pixel 9, S24` → **pick / chips** card, click an option → your click is sent as the next message.
- [ ] `Make a poll for team lunch: biryani, pizza, thali, sushi` → **poll**, vote, see counts move.
- [ ] `Quiz me on the French Revolution, 5 questions` → **quiz**, answer wrong on purpose → it scores and explains.
- [ ] `Flashcards: 10 Spanish verbs with English meaning` → **flashcards**, flip works on touch.
- [ ] `Compare Postgres vs SQLite for a small SaaS` → **compare** table, not a wall of text.
- [ ] `Chart India's GDP growth 2015–2024 as a bar chart` → **chart**, bars render, table toggle works.
- [ ] `Plan a 3-day Jaipur itinerary` → **itinerary** with day sections.
- [ ] `Timeline of the Mughal empire, 6 events` → **timeline**, events in order.
- [ ] `Turn that into a concept map` → **concept map**, nodes readable, no overlap on mobile.
- [ ] `Build me a tip calculator mini app` → **mini app** in a sandboxed iframe; the app works but cannot reach the Nexus page (by design).
- [ ] `Rating: how was this answer?` → **rating**, stars register.
- [ ] `Give me a 12-question sheet I can edit` → **sheet**, edit a cell and totals recalculate, CSV export downloads.
- [ ] `Show me four logo directions for a coffee brand` → **image variants**, images load.
- [ ] `Walk me through long division of 437 ÷ 8 step by step` → **tutor**, step controls advance/finish.

Sanity checks on every widget:

- [ ] No JSON / fence text ever leaks into the prose, even while streaming.
- [ ] Malformed cases fail quietly: ask for `6 widgets at once` → at most 6 mount, no crash.
- [ ] Widget styling matches the monochrome glass look (no stray colours).
- [ ] On a 390 px-wide phone the widget fits without horizontal scroll.
- [ ] Gallery `/widgets.html` renders all 33 example widgets, no blank cards.

---

## 3. Artifact Canvas

- [ ] `Build a single-file HTML dashboard showing my week` → canvas opens with **Preview** (sandboxed, renders) and **Code**.
- [ ] **Edit selection**: select text in the code → ask for a change → only that region changes.
- [ ] **Share** → link opens in a private window (logged out) and still renders.
- [ ] **Download** saves the file; opening it locally works.
- [ ] Oversized artifact (>120 KB) fails with a message, not a hang.

---

## 4. Connectors — "all tools should work perfectly"

Server already holds GitHub OAuth credentials; every other connector needs your
own token pasted in the panel (stored tab-only unless you're signed in).

- [ ] **GitHub OAuth**: Connectors → GitHub → Connect → authorise → shows **✓ Linked** → ask `list my repos` → real repo names come back.
- [ ] **GitHub read**: `show my 5 latest commits on <repo>` → real SHAs/dates.
- [ ] **GitHub write**: `commit a file TEST.md to <repo>` → approval card lists the exact change → **Approve** → verify on github.com → then **Cancel** a second time and confirm nothing is written.
- [ ] **Token paste**: Vercel (or Supabase / Neon) → paste token → Connect → ask a read question → real data.
- [ ] **Auto-approve lock**: before connecting, the auto-approve switch is disabled; after connecting it unlocks.
- [ ] **Disconnect**: shows unlinked and reads fail with a clear error, not a silent empty answer.
- [ ] **Bad token**: paste garbage → clear error, no crash, no leaked token in the UI.

---

## 5. MCP Apps (needs a real MCP server)

- [ ] MCP Apps → paste a server URL (+ bearer token if required) → it initialises and lists tools.
- [ ] Bad URL / unreachable server → readable error, panel stays usable.
- [ ] An app that sends `nexus:mcp-app` renders inside the sandboxed frame.

If you don't have an MCP endpoint handy, just do the two error cases — that's
enough to prove the panel is wired and not decorative.

---

## 6. Files, conversions, ZIP→GitHub

- [ ] Upload .pdf / .docx / .xlsx / .csv → converted and answerable ("what's in row 4?").
- [ ] Generate an image or doc → Download works, file appears in Files.
- [ ] Reload → Files list survives (per-browser persistence).
- [ ] **ZIP in → repo out (#48)**: paste a TransferNow/Drive link → `commit this zip to GitHub as <repo>` → unpacked, binaries intact, `.env`-style files skipped and reported.
- [ ] Huge ZIP / dead link → honest error message, no partial junk commit.

---

## 7. Layout, mobile, a11y, honesty

- [ ] Phone (390 px): composer, drawer, widgets, canvas all usable; keyboard doesn't cover the input.
- [ ] Tablet/landscape: no overlapping panels.
- [ ] Reduced-motion OS setting → motion calms down, nothing breaks.
- [ ] Keyboard only: Tab reaches composer, drawer, widget buttons; Esc closes sheets.
- [ ] Classic shell still works: `/workspace` loads, chat works, Files panel opens.
- [ ] No 500s in the network panel during a full session.

---

## Known limits (not bugs — don't file these)

- **Computer use** is not implemented (documented as out of scope in `docs/PENDING.md §J`).
- **Widgets are session-scoped** — they are not re-rendered from history after a
  reload until the persistence layer (Phase 2a) lands.
- **Accounts / encrypted vault** need `DATABASE_URL` + `NEXUS_SESSION_SECRET`;
  until those are set, sign-in and cross-device sync are dormant.
- **`-arena-ee08.vercel.app`** alias is behind Vercel deployment protection; use
  the canonical `upgrade-nexus-ai-assistant-1.vercel.app`.
