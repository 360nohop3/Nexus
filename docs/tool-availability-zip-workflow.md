# Tool availability and ZIP workflow — root cause and changes

## Findings

- **Tool disappearance:** `turn()` omitted schemas when a model was cached as `none`, even though the registry still contained tools. That made later turns behave like chat-only requests without recording a new provider attempt. Request logging also did not say whether schemas were sent or absent.
- **Attached ZIP context:** the browser retained the archive per chat, but model context normally contained only a local listing/read excerpt, not a full manifest on every active turn. Reads were browser-side and line/character bounded.
- **ZIP entry reads:** the server ZIP branch referenced an undefined `endLine` variable, so exact text-entry reads failed at runtime. **Google Drive ZIP reads:** the resolver did not handle Drive's confirmation form flow (including `drive.usercontent.google.com`), and candidate failures could collapse to a generic unresolved-link message. ZIP fetches were repeated rather than cached.
- **ZIP output:** existing generated-file ZIP support did not make a fetched source archive available to the browser-side text-edit workflow.
- **Optional setup observability:** optional tool enablement was implicit in environment checks, and Python package absence was discoverable only by inspecting runtime output.

## Changes

- Always send the currently registered tool schemas, including when a cached model mode says `none`. Emit structured logs with model, mode, and schema count; report an explicit missing-schema event when the count is zero. Startup logs show enabled tool names and disabled reasons, never secret values.
- Keep attached ZIPs scoped to their chat in browser storage and include a complete, path-numbered manifest plus the current bounded context on each model turn. Read exact-named text entries in the browser; enforce the existing archive, entry, line and character limits. Manifests larger than the 18,000-character context allowance fail with a clear message.
- Follow public Google Drive confirmation forms, including the usercontent host; retain specific timeout, rate-limit, download and missing-entry messages; cache resolved ZIPs for five minutes (up to three archives per process).
- Make small fetched ZIPs available as Files-panel artifacts. The browser can use an attached or explicitly selected fetched ZIP as the source for validated text add/replace/rename operations. Untouched entry contents are preserved and unsafe paths/non-text edits are rejected.
- Document optional configuration, startup diagnostics, `npm run setup:python`, and the standard-library-only fallback. Python tool absence and optional-wheel absence now have distinct diagnostics.

## Verification

- Acceptance-focused regression tests cover complete per-turn manifest generation and exact-path reads; Google Drive confirmation, caching and error reporting; schema transmission for a cached chat-only model; and validated archive edits with byte-identical untouched entry contents.
- `npm test`: 180 passed, 1 skipped, 0 failed (181 total).
- `npm run lint`, `npm run typecheck`, `npm run build`, and `git diff --check`: passed.
- `npm run setup:python` remains an explicit network-backed setup step for pinned SHA-256 wheels; after it succeeds, restart the app. The standard library remains available if optional wheels are absent. The setup was not run here because the Pyodide wheel CDN is outside this sandbox's allowed outbound hosts.
