# Nexus maintenance report

Original transfer: Nexus-arena-c15eef64-nexus (1).zip. No new application scaffold, no minified bundle edits. Evidence below applies to the final tree, **not** every intermediate commit. Provider responses in tests are mocks, not live acceptance tests.

| ID | Status | Files and evidence / decision |
|---|---|---|
| P0-1 | Fixed | package.json, package-lock.json, .nvmrc. Node 22.23.4; clean npm ci + all tests passed. |
| P0-2 | Fixed | public/assets, public/sql-wasm.wasm, public/nexus-wave.jpg, scripts/wave.sh, vendor/licenses, tests/static-assets.test.mjs. 70 fonts including CSS fallbacks. sql.js 1.17 browser WASM compatible in Chromium; original build version not identified. Replaceable wave. |
| P0-3 | Fixed | drizzle.config.ts, .env.example, NEXUS.md. dotenv used for CLI. Health passed; optional DATABASE_URL, no default credentials. |
| P0-4 | Fixed | .gitignore, removed upgrade-nexus-ai-assistant-images.zip. Archive inventory checked. |
| P1-1 | Fixed | docs/ui-contract.md, src/pages/api/convert/[format].js, src/lib/{convert,convert-worker,processor,scan,http}.mjs. tests/routes.test.mjs covers five supported outputs and 413/501. Static chart and plain text conversions, not full application equivalents. OCR/FFmpeg 501. |
| P1-2 | Fixed | src/pages/api/runs/[id]/events.js, tests/routes.test.mjs. No remote run creation; retry hint and immediate terminal Failed event. No open stream for periodic heartbeats. |
| P1-3 | Fixed | src/pages/api/tools/metrics.js, tests/routes.test.mjs. Ajv, allowlist, opt-in, 204. |
| P1-4 | Partly fixed | src/lib/proxy.mjs, src/pages/api/tools/{proxy/[id],web}.js, .env.example. tests/routes.test.mjs mocks all five; network chunk uses the extra tools/web endpoint. Upstream stream is capped incrementally but buffered before delivery to prevent leaking echoed keys. No progressive client streaming. |
| P1-5 | Fixed | src/pages/api/session.js, public/sw.js. tests/routes.test.mjs and Chromium offline reload. Also return processor flag required by bundle. |
| P2-1 | Fixed | vendor/py, vendor/wheels.sha256, src/lib/{python,pyodide-worker,pyodide-host}.mjs, next.config.ts, evals/run_evals.ts. Matplotlib missing before. tests/python.test.mjs imports all four packages and checks PNG signature, bridge restrictions, /proc/self/environ, timeout and allocation. Initial 350 MiB allocation unexpectedly succeeded; child-process V8 page limit now rejects it. Not a multi-tenant security boundary. |
| P2-2 | Fixed | src/lib/{files,sections,documents}.mjs, public/{nexus.js,zip-browser.mjs}, tests/documents.test.mjs. Basic text extraction, no guaranteed formatting; XML budgets in NEXUS.md. |
| P2-3 | Fixed | src/lib/{tools,create-document}.mjs, .env.example, dependencies. tests/documents.test.mjs confirms opt-in, schema and round trips; WinAnsi PDF only. |
| P2-4 | Fixed | src/lib/files.mjs, src/pages/api/guest/upload.js. tests/{documents,files,routes}.test.mjs exercise retrieval, fallback, upload excerpts. Ranges bypass indexing. |
| P2-5 | Fixed | NEXUS.md: 24 user-operated tools, no model-facing MCP. |
| P3-1 | Fixed | src/lib/core.mjs, tests/core.test.mjs: include_usage negotiation and multi-round token sums. |
| P3-2 | Fixed | src/lib/core.mjs, tests/core.test.mjs: eight executions max, final no-tools call, safe failure. |
| P3-3 | Fixed | src/lib/media.mjs, tests/media.test.mjs: owner/app polling for both models, full submission paths retained. |
| P3-4 | Fixed | src/lib/web.mjs, tests/providers.test.mjs: empty results handled. Documented keyless mode retained. |
| P3-5 | Fixed | src/lib/web.mjs, tests/providers.test.mjs: non-HTML trimmed text and ISO-8859-1 decoding. |
| P3-6 | Fixed | src/lib/artifacts.mjs, public/nexus.js, tests/artifacts.test.mjs: zero-byte artifact and download path. |
| P3-7 | Fixed | evals/run_evals.ts, .env.example. Typechecked; skips media unless EVAL_ALLOW_PAID=1, sanitizes failure excerpt, handles invalid lines and sets failure exit status. No live eval run. |
| P3-8 | Fixed | tests/{routes,artifacts,static-assets,documents,providers,core,media,python}.test.mjs. Includes Basic auth comparisons, Arena cleaning/errors, chat validation, fallback and 422, upload, origin, rate limit, size and provider guards. |
| P3-9 | Fixed | Dependency review: no proven unused direct dependency removed. npm audit: 8 moderate, 0 high/critical. Cheerio and drizzle-kit trees; no force upgrades. |
| P3-10 | Fixed | NEXUS.md, next.config.ts: 240-second chat and hosting limits documented. |
| P3-11 | Fixed | NEXUS.md and docs/ui-contract.md record behavior, limits and operator decisions. |
| S-1 | Fixed | src/instrumentation.ts, src/lib/access.mjs, .env.example. tests/routes.test.mjs verifies opt-in 503. Open by default for compatibility. |
| S-2 | Fixed | src/lib/http.mjs, src/pages/api/guest/{chat,upload,media}.js, src/lib/proxy.mjs. tests/routes.test.mjs: 31st request limited, separate socket IP allowed. Gateway still recommended. |
| S-3 | Fixed | src/lib/http.mjs, src/pages/api/guest/{chat,models,upload}.js, public/nexus.js. Header/origin tests and live curl checks. |

## Final command results

- npm ci: added 504 packages, audited 505. npm audit: moderate 8; info/low/high/critical 0.
- node --test tests/*.test.mjs: tests 63, pass 63, fail 0, cancelled 0, skipped 0, todo 0.
- npm run lint and npm run typecheck: exit 0. next typegen: Types generated successfully. tsc --noEmit --pretty false: exit 0.
- npm run build: compiled successfully, 3/3 static pages generated, 11 API routes listed. Managed production startup and /api/health passed. Chat .nft.json files: 124,638,842 bytes, including 15 wheels and both worker scripts; not a hosted deployment measurement.
- Chromium: workspace mounted, 0 observed 404s, worker SELECT 1 → 1, offline workspace reload rendered 393 text characters (same as online). Not every lazy tool was exercised.
- No configured local environment values or test credential markers found in checked install, dev, test, typegen, TypeScript or build logs. Mocked session and proxy tests check non-disclosure. Does not certify every possible live response.

### Dev server curl status codes

| Path | X-Nexus: 1 | Missing header | PUT | Oversize |
|---|---:|---:|---:|---:|
| POST /api/convert/Pandas | 200 | 400 | 405 | 413 |
| GET /api/runs/id/events | 200 | 400 | 405 | 413 |
| POST /api/tools/metrics (enabled) | 204 | 400 | 405 | 413 |
| POST /api/tools/proxy/exa | 503 | 400 | 405 | 413 |
| POST /api/tools/web | 503 | 400 | 405 | 413 |
| GET /api/session | 200 | 400 | 405 | 413 |

503 is expected with no Exa key. No production provider calls. The source changes were made in local commits; the archive contains the working tree, not the Git object database or stale snapshot.

## Open questions for the owner

- Replace the generated wave with the original artwork or keep the placeholder?
- Should NEXUS_REQUIRE_ACCESS_KEY=1 become the default in a breaking release?
- [Tavily](https://docs.tavily.com/documentation/keyless) explicitly documents keyless search, while [fal](https://docs.fal.ai/model-apis/model-endpoints/queue) confirms the subpath concern. Keep free keyless fallback or require billed, operator-managed credentials? Schedule migration of [deprecated OpenAI transcription models](https://developers.openai.com/api/docs/deprecations) and confirm legacy Unstructured access before deployment.
