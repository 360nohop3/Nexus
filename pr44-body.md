Answers "give him a TransferNow link — will he get the zip, modify it, and auto-commit to GitHub?":

**Already worked:** public sharing links (TransferNow/Drive/Dropbox/OneDrive) resolve to direct files and ZIP entries can be read; attached ZIPs can be edited locally in the browser; text files can be committed to GitHub after approval.

**The gap:** committing a ZIP's *contents* unpacked. The commit path only accepted model-authored text (binary entries like images/fonts couldn't round-trip), or the ZIP blob itself as a single file.

**New tool `commit_zip_to_github`** (51st tool, gated like other GitHub writes):
- Source: `url` (public ZIP link incl. TransferNow; resolves through the existing sharing resolver, 50 MB cap, login/password links refused) or `name` (a ZIP already in the Files panel).
- Unpacks entries server-side with bytes preserved (binary-safe), validates the whole archive first (100 files / 900 KB each, symlink/password/unsafe-path blocked by the existing ZIP inspector).
- Optional `edits`: full replacement text per entry path, applied before committing ("change the title in index.html first, then commit").
- Sensitive entries (`.env`, keys, credentials, tokens) are skipped and reported in the approval card, which lists every file with size + sha256 prefix like other commits.
- Runs through the standard approval gate (`commit_zip_to_github` executor registered for stateless token approvals; honors GitHub auto-approve toggle). Intent routing added so "commit this zip to GitHub" / "unpack this archive into my repo" / "put this transfernow zip on github" select it.

Service-worker cache bumped to **v32**; status-feed label and What's New entry added.

Tests: **368 pass / 1 skip / 0 fail** (new `tests/zip-commit.test.mjs`: unpack byte-fidelity, edits, sensitive skips, limit failures, registration/diagnostics, intent); lint/typecheck/build clean; live preview: tool enabled in session diagnostics, SW v32 served, health ok.

Try it: paste a public TransferNow ZIP link, say *"commit this zip to GitHub, and change the heading in index.html to Welcome first"* — approve the card and the repo gets the unpacked files.
