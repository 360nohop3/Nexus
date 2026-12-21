# Nexus round 2 — 20 December 2026

Source: supplied TransferNow nexus-coding-agent-fix.zip, 15,282,689 bytes. Its ZIP integrity check passed. The archive had no Git history; the initial commit imports that archive. No replacement application, edited minified UI, schema migration or live paid provider tests. Scope: supplied text ending at T7 plus S1–S10. The referenced sections 7–12 were not present.

## Evidence and decisions

- R1-1: lockfile, setup and delivery scripts, 70 referenced fonts, wasm, wave and all 15 SHA-256-pinned wheels. `npm run deliver` uses `git ls-files`, compares `unzip -l` for each split ZIP and verifies every archived file against disk. docs/DELIVERY_MANIFEST.txt covers tracked input files except itself. Extract both at the same root. Generated archives are not recursive inputs.
- R1-2, S10: a separate clean app-only extraction restored missing assets on install. Without vendor/py the worker actually printed `Python standard library only: packages unavailable, run npm run setup:python.` followed by `42`. With both archives, `npm run setup:python` printed `15 wheels verified`. Worker tests verify real offline dataframes, plots, CSV and binary packaging. The full mode is startup-dependent; restart after repairing packages.
- R1-3–5: settings and route tests cover explicit trusted proxies, ignored spoofing, shell presence, disabled processor, unsupported formats, and X-Nexus-Converter. Default processor on; per-instance limits only, use a gateway. Five limited conversions are documented in NEXUS.md. No external Docker processor was added.
- R1-6: before hardening, standard-library checks found exposed runtime references and shared bootstrap globals. Tests now check fresh globals, import guards, protected builtins hook, virtual root (not the host root), host proc, timeout and oversized allocation. Worker safeguards are not secure tenant isolation.
- R1-7–8: official sources and defaults are in NEXUS.md. Firecrawl data.web, Tavily keyless, Exa and standard Unstructured endpoints matched the docs. TRANSCRIBE_MODEL remains configurable. UI integration details in docs/ui-contract.md. No breaking audit fix forced.
- T1–T7: bounded observed mode cache, compatibility protocol, 50 intent cases, dynamic registry prompt, one targeted nudge, persistent safe errors and visible capability information. No probes. Auto does not reliably disclose a concrete model. A model can still fail to follow the protocol; a failed retry is not represented as a delivered file.
- S1–S2: scenarios.test.mjs checks mocked native/emulated delivery; python.test.mjs also archives an actual offline PNG and CSV and compares every byte. Browser smoke uses the compiled composer for S1, mocked output events for S2, and browser hooks for attachment follow-up and media. No real provider latency guarantee.
- S3–S5: browser-files.test.mjs checks tree, README, package.json, app.py, numbered entry and extension omissions. Recent matching chat turns retain the most recent ZIP in tab memory, not durable storage. Identical/truncated prior exchanges are not durable conversation IDs. Reattach after reload or context eviction. Download artifacts before closing the tab.
- S6–S9: OpenAI PNG via mocked fetch and Fal queued polling via mocked requests. Fal takes priority; no second paid fallback. Missing configuration offers SVG; SVG delivery tested with a mocked model. Set ARENA_API_KEY to use model tools and FAL_KEY or OPENAI_API_KEY for raster images. Set NEXUS_ACCESS_KEY and protect the deployment before enabling paid providers. No keys bundled. Local mode is not a hosted model.

## Chromium (mocked network)

```text
S1 Chromium composer to actual downloadable ZIP: 153 ms
S3–4 browser retained archive without reattachment
S2 browser ZIP preserved prior artifact bytes
S6 mocked OpenAI PNG decoded in Files
Mobile Files, reopen and capabilities passed

```

## Clean extraction output (test summary excerpt)

```text
$ npm ci
npm warn deprecated @esbuild-kit/esm-loader@2.6.5: Merged into tsx: https://tsx.hirok.io
npm warn deprecated whatwg-encoding@3.1.1: Use @exodus/bytes instead for a more spec-conformant and faster implementation
npm warn deprecated @esbuild-kit/core-utils@3.3.2: Merged into tsx: https://tsx.hirok.io
npm warn deprecated eslint@9.39.4: This version is no longer supported. Please see https://eslint.org/version-support for other options.

> postinstall
> node scripts/postinstall.mjs


added 509 packages, and audited 510 packages in 13s

176 packages are looking for funding
  run `npm fund` for details

8 moderate severity vulnerabilities

To address issues that do not require attention, run:
  npm audit fix

To address all issues (including breaking changes), run:
  npm audit fix --force

Run `npm audit` for details.
$ npm run setup:assets

> setup:assets
> node scripts/sync-assets.mjs

70 fonts, wasm and wave ready
$ npm test

> test
> node --test tests/*.test.mjs

1..131
# tests 131
# suites 0
# pass 131
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 48210.960407
$ npm run lint

> lint
> eslint .

$ npm run typecheck

> typecheck
> tsc --noEmit

$ npm run build

> build
> next build

▲ Next.js 16.4.6 (Turbopack)
✓ Running next.config.ts took 30ms

  Creating an optimized production build ...
✓ Compiled successfully in 3.2s
  Running TypeScript ...
  Finished TypeScript in 1760ms ...
  Collecting page data using 3 workers ...
  Generating static pages using 3 workers (0/3) ...
✓ Generating static pages using 3 workers (3/3) in 396ms
  Finalizing page optimization ...

Route (app)
┌ ○ /_not-found
└ ƒ /api/health

Route (pages)
┌ ƒ /api/convert/[format]
├ ƒ /api/guest/chat
├ ƒ /api/guest/media
├ ƒ /api/guest/models
├ ƒ /api/guest/upload
├ ƒ /api/runs/[id]/events
├ ƒ /api/session
├ ƒ /api/tools/metrics
├ ƒ /api/tools/proxy/[id]
└ ƒ /api/tools/web

○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand


$ npm audit
# npm audit report

css-what  2.0.0 - 8.0.0
Severity: moderate
css-what accepts and re-emits raw CSS structural delimiters in selectors (scope-escape / CSS injection in consumers) - https://github.com/advisories/GHSA-4x64-245j-54h4
css-what: Deeply nested selectors overflow the parser call stack - https://github.com/advisories/GHSA-2xp8-p559-r942
css-what: Serializing deeply nested selector ASTs exhausts the call stack - https://github.com/advisories/GHSA-9j36-46c5-8qff
fix available via `npm audit fix --force`
Will install cheerio@0.22.0, which is a breaking change
node_modules/css-what
  cheerio-select  >=1.0.0
  Depends on vulnerable versions of css-select
  Depends on vulnerable versions of css-what
  node_modules/cheerio-select
    cheerio  >=1.0.0-rc.1
    Depends on vulnerable versions of cheerio-select
    node_modules/cheerio
  css-select  2.1.0 - 6.0.0
  Depends on vulnerable versions of css-what
  node_modules/css-select

esbuild  <=0.24.2
Severity: moderate
esbuild enables any website to send any requests to the development server and read the response - https://github.com/advisories/GHSA-67mh-4wv8-2f99
fix available via `npm audit fix --force`
Will install drizzle-kit@0.18.1, which is a breaking change
node_modules/@esbuild-kit/core-utils/node_modules/esbuild
  @esbuild-kit/core-utils  *
  Depends on vulnerable versions of esbuild
  node_modules/@esbuild-kit/core-utils
    @esbuild-kit/esm-loader  *
    Depends on vulnerable versions of @esbuild-kit/core-utils
    node_modules/@esbuild-kit/esm-loader
      drizzle-kit  0.19.0 - 1.0.0-beta.1-fd8bfcc
      Depends on vulnerable versions of @esbuild-kit/esm-loader
      node_modules/drizzle-kit

8 moderate severity vulnerabilities

To address issues that do not require attention, run:
  npm audit fix

To address all issues (including breaking changes), run:
  npm audit fix --force

```
