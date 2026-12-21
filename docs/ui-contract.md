# Compiled client contract
index-BV9cpSEJ.js xr sends X-Nexus: 1 even for GET session. keys is an array of display names (Exa, Tavily, Firecrawl). sw controls registration vs unregistration; processor gates the isolated Docker processor UI. metrics gates safe-tool POST tools/metrics JSON {id,ms,failed} (no result used).

POST convert/:name takes application/octet-stream up to 4194304 bytes. DY downloads Nexus.<ext> from the response blob. Pandas csv→txt; Plotly csv→html (labels and numbers); openpyxl csv→xlsx; python-docx txt/md→docx; PyMuPDF pdf→txt; Tesseract OCR png/jpg/jpeg→txt; FFmpeg wav/flac/ogg→mp3.

GET runs/:id/events is for persisted remote runs only. Guest chat uses nexusChat and no server run registry. wY reads unnamed SSE data lines with status, text or delta. Failed is terminal. On transport failure wY tries GET runs/:id then sleeps 1500ms. A retry hint alone is not consumed.

network-oe-9pXzO.js posts multipart to tools/proxy/whisper (file, model, response_format) or unstructured (files), with X-Connection-Id or X-Provider-Key; search is not in this branch.
Web Reader calls POST tools/web {provider,query} and maps results, rather than calling tools/proxy directly.

## Round 2 additions

- The compiled assets stay unchanged. public/nexus.js inserts #nexus-files-toggle and #nexus-results with a collapsible capabilities list, file links and media. #nexus-results opens on output. The service worker cache version changed to v3.
- GET /api/session?model=ID returns capabilities: image (provider or null), video, speech, search, documents, python (full, stdlib, unavailable), zip, fileTools, toolMode. sw is shell-dependent. processor defaults on unless NEXUS_PROCESSOR=0. Conversion responses use X-Nexus-Converter: lightweight; only the five conversions in NEXUS.md are implemented. Other processors return 501.
- POST /api/guest/models preserves models and auto; modes maps IDs to observations. NDJSON may contain {mode,notice}, {step}, {delta}, {artifact}, {job}, {done} or {error}. A notice and safe errors also enter the assistant text. GET /api/guest/media uses X-Nexus: 1 like chat and session.
- nexusFiles processes ZIPs locally. nexusChat may include selected untrusted ZIP text on follow-ups. Recent contexts match the preceding prompt and answer; reload, history truncation or eviction can require reattachment. POST chat may include outputs:[{name,data}] (canonical base64, 20 files, 2 MB decoded total). Only explicit ZIP requests resolve them. create_zip.files accepts {name,content} or {name,source}, never both. Binary bytes stay out of chat messages. Match source to an output name. Tool loops share the eight-call cap; emulation only parses whole assistant fences, not displayed HTML or tool results.
- Browser smoke: run scripts/browser-smoke.mjs with playwright-core installed externally and CHROMIUM_PATH set. PLAYWRIGHT_MODULE may specify an absolute ESM module path. All HTTP is intercepted.
