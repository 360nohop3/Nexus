const TEXT_EXTENSIONS =
  "txt md csv json js jsx ts tsx py sql java css html log cpp rs go xml yaml yml tsv jsonl toml ini cfg sh c h hpp php rb kt swift htm svg ipynb".split(
    " ",
  );
const nexusRuns = new Map();
const archives = new WeakMap();
const contexts = new Map();
function remember(state) {
  contexts.delete(state.chat);
  contexts.set(state.chat,state);
  if(contexts.size>12)contexts.delete(contexts.keys().next().value);
}
async function prepare(body, state, attached, hadZip) {
  const question = body.messages.at(-1).content;
  const {pythonArchiveMount,saveLocalArchive}=await import('/zip-browser.mjs');
  const {restoreArchive,selectSource,archiveContext,checkContext}=await import('/archive-turn.mjs');
  await restoreArchive(state,attached);
  const source = selectSource(state,question,!!attached);
  delete body.archiveFiles;
  if(!source && !/https?:\/\//i.test(question) && (hadZip||/\b(?:manifest|entry\s*#?\d+|(?:read|open|list|inspect|load)\b.*(?:zip|archive))\b/i.test(question)))
    throw Error('ZIP not attached or unavailable in this browser. Re-attach it to this chat.');
  if(source){
    const local=await archiveContext(source,question,source.fetched ? null : state.next,body.localOnly);
    if(!source.fetched){
      state.next=local.next||null;
      remember(state);
      if(!await saveLocalArchive(state.zip,state.chat,state.next))
        window.nexusOutput({status:'Local ZIP storage unavailable. Re-attach after refreshing.'});
    }
    if(body.localOnly)return local.text;
    if(source.editing)body.archiveEdit=true;
    let pythonMount;
    if(/\b(?:use|run|execute)\s+python\b/i.test(question)&&/\b(?:zip|archive)\b/i.test(question)&&
      confirm('Send bounded text entries from this ZIP to the server for Python analysis (up to 100 KB)?')){
      pythonMount=await pythonArchiveMount(source.file);
      body.archiveFiles=pythonMount.files;
    }
    if (pythonMount) {
      const paths = pythonMount.files.map((entry) => entry.name).join("\n").slice(0,3000);
      local.text += `\nPython read-only mount: /home/pyodide/archive/ contains ${pythonMount.files.length} of ${pythonMount.totalTextFiles} text entries. Paths: ${paths || "none"}. ${pythonMount.omitted ? `${pythonMount.omitted} entries omitted due to per-file/total mount limits.` : "All text entries fit in the mount."} These files are read-only; use only for the requested computation.`;
    }
    body.messages.splice(-1,0,{role:"user",content:local.text});
    checkContext(body);
  }
  const wantsOutputs =
    /\b(zip|archive)\b/i.test(question) ||
    /\b(commit|deploy|push|publish|ship|upload)\b/i.test(question) ||
    /\b(github|gitlab|netlify|vercel)\b/i.test(question);
  if (!source?.editing && wantsOutputs) {
    let left = 2000000;
    body.outputs = [];
    for (const [name, data] of [...state.outputs].reverse()) {
      if (/\.zip$/i.test(name)) continue;
      if (!/^[a-zA-Z0-9 _./-]+$/.test(name) || data.length > 2666668) continue;
      const size = atob(data).length;
      if (size > left) continue;
      left -= size;
      body.outputs.push({ name, data });
    }
  }
  return source;
}
let panel,
  filesButton,
  details,
  modeLabel,
  modeRevision = 0;
function setMode(mode) {
  modeRevision++;
  if (!modeLabel) return;
  modeLabel.textContent =
    mode === "emulated"
      ? "Compatibility"
      : mode === "none"
        ? "Tool support unconfirmed"
        : mode === "native"
          ? "Native tools"
          : "Tool mode pending";
}
// Friendly sign-in: when the server has NEXUS_ACCESS_KEY set, the user
// pastes the key once into the prompt below. It is kept in this browser
// only (localStorage) and sent as HTTP Basic on API calls, so nobody
// ever faces the browser's native password dialog. Server gate unchanged.
function storedAccessKey() {
  try {
    return localStorage.getItem("nexus-access-key") || "";
  } catch {
    return ""; // storage unavailable (private mode): prompt every load
  }
}
/* Pasted connector credentials: the owner (or any signed-in user) may
   paste their own connector token in the Connect panel instead of
   setting server env vars. Stored ONLY in this tab's sessionStorage,
   sent as a base64url header with this app's own API calls, and used
   server-side only for those requests (never persisted or logged
   server-side). GitHub is excluded: it uses the OAuth button. */
const PASTED_TOKENS_KEY = "nexus-connector-tokens-v1";
function pastedConnectorTokens() {
  try {
    const v = JSON.parse(sessionStorage.getItem(PASTED_TOKENS_KEY) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
function savePastedConnectorTokens(map) {
  try {
    const clean = {};
    for (const [k, v] of Object.entries(map || {})) {
      const val = String(v || "").trim();
      if (val) clean[k] = val;
    }
    if (Object.keys(clean).length)
      sessionStorage.setItem(PASTED_TOKENS_KEY, JSON.stringify(clean));
    else sessionStorage.removeItem(PASTED_TOKENS_KEY);
  } catch {
    /* storage unavailable: pasting lasts for this page load only */
  }
}
function connectorTokensHeader() {
  const t = pastedConnectorTokens();
  if (!Object.keys(t).length) return "";
  let bin = "";
  for (const b of new TextEncoder().encode(JSON.stringify(t)))
    bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function apiFetch(url, opts = {}) {
  const key = storedAccessKey();
  const headers = { ...(opts.headers || {}) };
  const pastedTokens = connectorTokensHeader();
  if (pastedTokens) headers["x-nexus-connector-tokens"] = pastedTokens;
  if (key) {
    let bin = "";
    for (const b of new TextEncoder().encode("nexus:" + key))
      bin += String.fromCharCode(b);
    headers.Authorization = "Basic " + btoa(bin);
  }
  return fetch(url, { ...opts, credentials: "same-origin", headers });
}
/* Live-run guard: the shell subscribes to /api/runs/<id>/events the
   moment a run is marked remote — before the chat POST has created
   the server run (big attachments are prepared first) — and a
   momentary "not found" there used to lock the run into a terminal
   Failed state that later completion updates could not undo. While
   this page itself owns the run (window.nexusChat below), answer the
   events subscription locally with the direct stream's outcome, so
   the background subscription can never kill or confuse a live run.
   After a reload (no local owner) the real endpoint is used. */
const localLiveRuns = new Map();
function trackLocalRun(id) {
  if (typeof id !== "string" || !id) return;
  let resolve;
  const done = new Promise((r) => {
    resolve = r;
  });
  localLiveRuns.set(id, { done, resolve });
  setTimeout(
    () =>
      settleLocalRun(id, {
        status: "Failed",
        text: "This run took too long and was marked timed out.",
      }),
    16 * 60 * 1000,
  );
}
function settleLocalRun(id, outcome) {
  const rec = localLiveRuns.get(id);
  if (!rec) return;
  localLiveRuns.delete(id);
  rec.resolve(outcome || { status: "Failed", text: "Something went wrong." });
}
async function localRunEventsResponse(rec, signal) {
  const aborted = () =>
    signal?.reason || new DOMException("Aborted", "AbortError");
  const outcome = await new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(aborted());
    const onAbort = () => reject(aborted());
    signal?.addEventListener?.("abort", onAbort, { once: true });
    rec.done.then((v) => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve(v);
    });
  });
  // The direct caller applies its Completed patch as soon as
  // nexusChat returns; give it a head start so this subscription
  // never lands the terminal state first.
  await new Promise((r) => setTimeout(r, 120));
  if (signal?.aborted) throw aborted();
  return new Response(
    `data: ${JSON.stringify({
      status: outcome.status || "Completed",
      text: outcome.text || "",
    })}\n\n`,
    {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}
const nativeFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  try {
    const rawUrl = typeof input === "string" ? input : input?.url || "";
    const url = new URL(rawUrl, window.location.href);
    const method = String(
      init?.method || input?.method || "GET",
    ).toUpperCase();
    const m =
      url.origin === window.location.origin && method === "GET"
        ? url.pathname.match(/^\/api\/runs\/([^/]+)\/events$/)
        : null;
    const rec = m ? localLiveRuns.get(decodeURIComponent(m[1])) : null;
    if (rec)
      return localRunEventsResponse(rec, init?.signal || input?.signal);
  } catch {}
  return nativeFetch(input, init);
};
let accessKeyPrompt = null;
function promptAccessKey() {
  if (accessKeyPrompt) return accessKeyPrompt;
  accessKeyPrompt = new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "nexus-login-overlay";
    const card = document.createElement("form");
    card.className = "nexus-login-card";
    const title = document.createElement("strong");
    title.textContent = "Welcome to Nexus";
    const text = document.createElement("p");
    text.textContent =
      "This Nexus is protected by an access key. Paste the key from \u201Cnpm run setup\u201D (or given by the owner) — it stays in this browser only.";
    const input = document.createElement("input");
    input.type = "password";
    input.autocomplete = "current-password";
    input.placeholder = "Access key";
    input.setAttribute("aria-label", "Access key");
    const buttons = document.createElement("div");
    buttons.className = "nexus-login-buttons";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Not now";
    const unlock = document.createElement("button");
    unlock.type = "submit";
    unlock.className = "is-unlock";
    unlock.textContent = "Unlock";
    buttons.append(cancel, unlock);
    card.append(title, text, input, buttons);
    overlay.append(card);
    (document.getElementById("nexus-root") || document.body).append(overlay);
    const finish = (value) => {
      document.removeEventListener("keydown", onEsc, true);
      overlay.remove();
      accessKeyPrompt = null;
      resolve(value);
    };
    const onEsc = (ev) => {
      if (ev.key === "Escape") finish("");
    };
    document.addEventListener("keydown", onEsc, true);
    cancel.onclick = () => finish("");
    card.onsubmit = (ev) => {
      ev.preventDefault();
      const value = input.value.trim();
      if (!value) {
        input.focus();
        return;
      }
      try {
        localStorage.setItem("nexus-access-key", value);
      } catch {
        /* storage unavailable: key applies to this tab only via prompt */
      }
      finish(value);
    };
    requestAnimationFrame(() => input.focus());
  });
  return accessKeyPrompt;
}
async function loadCapabilities(model = "", retry = false) {
  const revision = ++modeRevision;
  try {
    const response = await apiFetch(
      "/api/session?model=" + encodeURIComponent(model),
      { headers: { "X-Nexus": "1" } },
    );
    if (response.status === 401) {
      if (!retry && (await promptAccessKey()))
        return loadCapabilities(model, true);
      throw Error("401");
    }
    const {capabilities:c, tools} = await response.json();
    if (!c) throw Error();
    if (revision === modeRevision) setMode(c.toolMode);
    details.replaceChildren();
    for (const [label, value] of Object.entries({
      Chat: c.chat ? "Arena configured" : "Set ARENA_API_KEY",
      Registered: tools.enabled.join(", "),
      Images: c.image || "Set FAL_KEY or OPENAI_API_KEY",
      Video: c.video ? "Fal" : "Set FAL_KEY",
      Speech: c.speech ? "OpenAI" : "Set OPENAI_API_KEY",
      Search: c.search,
      Python: tools.disabled.run_code || tools.notes.python_packages || "Full · verified wheels",
      Worker: "No internet or pip",
      Fetch: "Public links only",
      Documents: c.documents ? "On" : "Set NEXUS_DOCUMENTS=1",
      "Files & ZIP": c.zip && c.fileTools ? "On" : "Off",
    })) {
      const row = document.createElement("div");
      const title = document.createElement("dt");
      const val = document.createElement("dd");
      title.textContent = label;
      val.textContent = value;
      row.append(title, val);
      details.append(row);
    }
  } catch (e) {
    details.textContent =
      e?.message === "401"
        ? "Sign-in required. Enter the Nexus access key to continue."
        : "Capabilities unavailable.";
  }
}
function showPanel(open) {
  panel.hidden = !open;
  filesButton.setAttribute("aria-expanded", String(open));
}
function refreshFiles() {
  const count = panel.querySelectorAll(":scope > div").length;
  filesButton.querySelector("span").textContent =
    "Files" + (count ? " · " + count : "");
  panel.querySelector("p").hidden = count > 0;
}
addEventListener("DOMContentLoaded", () => {
  panel = document.createElement("section");
  panel.id = "nexus-results";
  panel.setAttribute("aria-label", "Files");
  panel.hidden = true;
  panel.innerHTML = `<header><strong>Files</strong><button aria-label="Close files">×</button></header><small></small><p>Generated files and media will appear here.</p><details><summary>Capabilities</summary><dl></dl></details>`;
  modeLabel = panel.querySelector("small");
  details = panel.querySelector("dl");
  filesButton = document.createElement("button");
  filesButton.id = "nexus-files-toggle";
  filesButton.setAttribute("aria-controls", panel.id);
  filesButton.setAttribute("aria-expanded", "false");
  filesButton.innerHTML =
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M3 10h18"/></svg><span>Files</span>';
  document.body.append(panel, filesButton);
  function place() {
    const anchor = document.querySelector("button.connection");
    if (anchor && filesButton.nextSibling !== anchor)
      anchor.before(filesButton);
    else if (!anchor && !filesButton.isConnected)
      document.body.append(filesButton);
  }
  const root = document.getElementById("nexus-root");
  new MutationObserver(place).observe(root, {
    childList: true,
    subtree: true,
  });
  new MutationObserver(() => placeStatusFeeds()).observe(root, {
    childList: true,
    subtree: true,
  });
  // Blur-to-clear entrance for messages that arrive after load. Entries
  // already on screen (restored history) are marked seen up front so page
  // loads stay still; the class is dropped on animationend so streaming
  // text updates into the same node never replay it.
  const seenEntries = new WeakSet(
    document.querySelectorAll(".answer, .question"),
  );
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const animateNewEntries = () => {
    for (const entry of document.querySelectorAll(".answer, .question")) {
      if (seenEntries.has(entry)) continue;
      seenEntries.add(entry);
      entry.classList.add("nexus-enter");
      // Inline animation as well as the class: React re-renders during
      // streaming can rewrite className, but the inline style survives, so
      // the blur-in is not cut short mid-stream. Skipped when the user
      // prefers reduced motion (CSS disables the class version too).
      if (!reduceMotion.matches)
        entry.style.animation =
          "nexus-enter 0.55s cubic-bezier(0.22, 0.61, 0.36, 1) both";
      entry.addEventListener(
        "animationend",
        () => {
          entry.classList.remove("nexus-enter");
          entry.style.animation = "";
        },
        { once: true },
      );
    }
  };
  new MutationObserver(animateNewEntries).observe(root, {
    childList: true,
    subtree: true,
  });
  place();
  filesButton.onclick = () => showPanel(panel.hidden);
  panel.querySelector("header button").onclick = () => showPanel(false);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") showPanel(false);
  });
  void restoreGeneratedFiles().then(
    () => resumeActiveRun(),
    () => resumeActiveRun(),
  );
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void resumeActiveRun();
  });
  addEventListener("pageshow", (e) => {
    if (e.persisted) void resumeActiveRun();
  });
  loadCapabilities();
});
/* Flying send cube: when a message is sent, a small 3D cube carrying the
   first words lifts out of the composer, arcs across the canvas and lands
   softly on the new question bubble as it blur-settles in. Capture-phase
   listeners read the textarea BEFORE React clears it on send; the real
   send is never blocked or delayed. Attachment-only sends skip it. */
(() => {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let flying = 0;
  function launchSendCube(text, textarea) {
    if (reduceMotion.matches || flying >= 3 || !textarea) return;
    const clean = String(text || "").trim();
    if (!clean) return;
    const rect = textarea.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    flying++;
    const SIZE = 64;
    const wrap = document.createElement("div");
    wrap.className = "nexus-send-cube";
    wrap.setAttribute("aria-hidden", "true");
    const inner = document.createElement("div");
    inner.className = "nexus-cube-inner";
    const front = document.createElement("div");
    front.className = "nexus-cube-face is-front";
    const label = document.createElement("span");
    label.textContent =
      clean.length > 44 ? clean.slice(0, 44).trimEnd() + "…" : clean;
    front.append(label);
    const top = document.createElement("div");
    top.className = "nexus-cube-face is-top";
    const right = document.createElement("div");
    right.className = "nexus-cube-face is-right";
    inner.append(front, top, right);
    wrap.append(inner);
    document.body.append(wrap);
    const startX = rect.left + 24;
    const startY = rect.top + rect.height / 2 - SIZE / 2;
    const conv = document.querySelector(".conversation");
    let targetX, targetY;
    if (conv) {
      const cr = conv.getBoundingClientRect();
      targetX = cr.right - SIZE - 16;
      targetY = cr.bottom - 64;
    } else {
      targetX = window.innerWidth - SIZE - 28;
      targetY = window.innerHeight * 0.55;
    }
    const needle = clean.slice(0, 24);
    let landed = false;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      flying = Math.max(0, flying - 1);
      wrap.remove();
    };
    const t0 = performance.now();
    const DUR = 780;
    const easeInOut = (t) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    function step(now) {
      if (finished) return;
      // Retarget onto the real question bubble the moment React mounts it.
      if (!landed && needle) {
        const qs = document.querySelectorAll(".question");
        for (let i = qs.length - 1; i >= 0; i--) {
          if (qs[i].textContent.includes(needle)) {
            const qr = qs[i].getBoundingClientRect();
            if (qr.width) {
              targetX = qr.right - SIZE / 2;
              targetY = qr.top + qr.height / 2 - SIZE / 2;
              landed = true;
            }
            break;
          }
        }
      }
      const t = Math.min(1, (now - t0) / DUR);
      const e = easeInOut(t);
      const cx = startX + (targetX - startX) * e;
      const cy =
        startY + (targetY - startY) * e - Math.sin(Math.PI * t) * 66;
      wrap.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      inner.style.transform = `rotateX(${16 - 24 * e}deg) rotateY(${-34 + 60 * e}deg) scale(${1 - 0.16 * e})`;
      wrap.style.opacity =
        t > 0.82 ? String(Math.max(0, 1 - (t - 0.82) / 0.18)) : "1";
      if (t < 1) requestAnimationFrame(step);
      else finish();
    }
    requestAnimationFrame(step);
    setTimeout(finish, 1600);
  }
  document.addEventListener(
    "click",
    (event) => {
      const btn = event.target.closest?.(".composer .send");
      if (!btn || btn.disabled) return;
      // The same button becomes Stop while a turn runs — never fly then.
      if (btn.title && btn.title !== "Send message") return;
      const ta =
        document.querySelector('.composer textarea[aria-label="Message Nexus"]') ||
        document.querySelector(".composer textarea");
      if (ta) launchSendCube(ta.value, ta);
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.nativeEvent?.isComposing)
        return;
      const ta = event.target;
      if (!(ta instanceof HTMLTextAreaElement) || !ta.closest(".composer"))
        return;
      launchSendCube(ta.value, ta);
    },
    true,
  );
})();
// Live status feed (replaces the old execution-steps timeline): one feed
// element per running turn, claimed onto that turn's answer element and
// kept in place across React re-renders by placeStatusFeeds(). Finished
// working areas collapse to a single tappable line (native <details>).
const statusRecords = new Map();
const statusModulePromise = import("./chat-status.mjs").catch(() => null);
function renderStatusFeed(record) {
  const { el, mod } = record;
  const activeItem = record.items.find(
    (i) => i.type === "work" && i.state === "active",
  );
  // Skip no-op rebuilds: replaceChildren() would destroy and recreate the
  // spinner node, restarting its spin animation on every publish (the
  // buffering looked frozen whenever publishes came in bursts). The
  // elapsed timer below updates the clock in place without a rebuild.
  const feedSignature = JSON.stringify(
    record.items.map((i) => [
      i.type,
      i.text || "",
      i.label || "",
      i.detail || "",
      i.state || "",
      i.outcome || "",
      i.startedAt || 0,
    ]),
  );
  if (record._feedSignature === feedSignature && el.childElementCount)
    return;
  record._feedSignature = feedSignature;
  el.replaceChildren();
  record.items.forEach((item, index) => {
    if (item.type === "opening" || item.type === "update") {
      const p = document.createElement("p");
      p.className =
        item.type === "opening" ? "nexus-status-opening" : "nexus-status-update";
      if (item.type === "update") p.setAttribute("aria-live", "polite");
      p.textContent = item.text;
      el.append(p);
      return;
    }
    if (item.type === "terminal") {
      const p = document.createElement("p");
      p.className = `nexus-status-terminal is-${item.state}`;
      p.setAttribute("aria-live", "polite");
      p.textContent = item.text;
      el.append(p);
      return;
    }
    const details = document.createElement("details");
    details.className = `nexus-work is-${item.state}`;
    details.dataset.i = String(index);
    details.open = item.state === "active" || record.open.has(index);
    const summary = document.createElement("summary");
    const icon = document.createElement("span");
    icon.className = "nexus-work-icon";
    icon.setAttribute("aria-hidden", "true");
    if (item.state === "active") {
      const spinner = document.createElement("span");
      spinner.className = "nexus-spinner";
      icon.append(spinner);
    } else
      icon.textContent =
        item.state === "done" ? "\u2713" : item.state === "failed" ? "\u2715" : "\u25a0";
    const label = document.createElement("span");
    label.className = "nexus-work-label";
    label.textContent = item.label;
    const time = document.createElement("span");
    time.className = "nexus-work-time";
    if (item.state === "active") {
      time.dataset.nexusElapsed = "";
      time.textContent = mod.formatElapsed(0);
    } else time.textContent = mod.formatElapsed(item.durationMs || 0);
    summary.append(icon, label, time);
    const body = document.createElement("div");
    body.className = "nexus-work-body";
    if (item.outcome) {
      const p = document.createElement("p");
      p.className = "nexus-work-outcome";
      p.textContent = item.outcome;
      body.append(p);
    }
    if (item.detail) {
      const p = document.createElement("p");
      p.textContent = item.detail;
      body.append(p);
    }
    const meta = document.createElement("p");
    meta.className = "nexus-work-meta";
    meta.textContent =
      item.state === "active"
        ? `Started ${new Date(item.startedAt).toLocaleTimeString()}`
        : `Started ${new Date(item.startedAt).toLocaleTimeString()} \u00b7 took ${mod.formatElapsed(item.durationMs || 0)}`;
    body.append(meta);
    details.append(summary, body);
    el.append(details);
  });
  // Keep the elapsed clock ticking only while a step is active.
  if (activeItem && !record.timer) {
    record.timer = setInterval(() => {
      const span = el.querySelector("[data-nexus-elapsed]");
      if (span && record.feed?.active) {
        const next = mod.formatElapsed(
          Date.now() - record.feed.active.startedAt,
        );
        if (span.textContent !== next) span.textContent = next;
      }
    }, 250);
  } else if (!activeItem && record.timer) {
    clearInterval(record.timer);
    record.timer = null;
  }
}
const AUTO_APPROVE_KEY = "nexus-autoapprove-";
function autoApproveOn(connectorId) {
  try {
    return (
      !!connectorId &&
      localStorage.getItem(AUTO_APPROVE_KEY + connectorId) === "1"
    );
  } catch {
    return false;
  }
}
function setAutoApprove(connectorId, on) {
  try {
    if (on) localStorage.setItem(AUTO_APPROVE_KEY + connectorId, "1");
    else localStorage.removeItem(AUTO_APPROVE_KEY + connectorId);
  } catch {
    return;
  }
}
const APPROVAL_LABELS = {
  create_github_repo: "Create GitHub repository",
  commit_to_github: "Commit to GitHub",
  create_github_issue: "Create GitHub issue",
  fork_github_repo: "Fork GitHub repository",
  deploy_to_vercel: "Deploy to Vercel",
  deploy_to_netlify: "Deploy to Netlify",
  commit_to_gitlab: "Commit to GitLab",
  create_gitlab_project: "Create GitLab project",
  supabase_insert: "Insert into Supabase",
  neon_sql: "Run SQL on Neon",
  cloudflare_upsert_dns: "Change Cloudflare DNS",
  sentry_resolve_issue: "Resolve Sentry issue",
  deploy_to_render: "Deploy on Render",
  hf_create_repo: "Create Hugging Face repo",
};
// Server-enforced confirmation card: the write has NOT run yet. Approve
// sends only the approval id + decision; the server executes exactly the
// stored action (single-use, expiring) and returns its result.
function showApprovalCard(approval, feedEl) {
  if (!approval?.id || !feedEl) return;
  const card = document.createElement("section");
  card.className = "nexus-approval-card";
  card.setAttribute("aria-label", "Confirmation required");
  const title = document.createElement("strong");
  title.textContent = "Confirm: " + (APPROVAL_LABELS[approval.tool] || approval.tool || "action");
  const target = document.createElement("p");
  target.className = "nexus-approval-target";
  target.textContent = approval.target || "";
  const list = document.createElement("ul");
  for (const line of approval.changes || []) {
    const li = document.createElement("li");
    li.textContent = line;
    list.append(li);
  }
  const serverAutoPref = window.__nexusServerAutoApprove?.[approval.connector];
  const autoApprove =
    !!approval.connector &&
    approval.autoApprovable !== false &&
    (typeof serverAutoPref === "boolean"
      ? serverAutoPref
      : autoApproveOn(approval.connector));
  const meta = document.createElement("p");
  meta.className = "nexus-approval-meta";
  meta.textContent =
    "Nothing has run yet. Single-use approval for exactly these changes" +
    (approval.expiresAt ? ` · expires ${new Date(approval.expiresAt).toLocaleTimeString()}` : "") +
    (approval.argsHash ? ` · ref ${approval.argsHash}` : "") +
    (autoApprove
      ? " · Auto-approve ON for this connector — running without asking"
      : "");
  const buttons = document.createElement("div");
  buttons.className = "nexus-approval-buttons";
  const status = document.createElement("p");
  status.className = "nexus-approval-status";
  status.setAttribute("aria-live", "polite");
  const approveBtn = document.createElement("button");
  approveBtn.type = "button";
  approveBtn.className = "is-approve";
  approveBtn.textContent = "Approve";
  const rejectBtn = document.createElement("button");
  rejectBtn.type = "button";
  rejectBtn.className = "is-reject";
  rejectBtn.textContent = "Reject";
  const decide = async (decision) => {
    approveBtn.disabled = true;
    rejectBtn.disabled = true;
    status.textContent =
      decision === "approve"
        ? autoApprove
          ? "Auto-approved — running the action…"
          : "Running the approved action…"
        : "Rejecting…";
    try {
      const r = await apiFetch("/api/connectors/approve", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-Nexus": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ id: approval.id, decision }),
        signal: AbortSignal.timeout(180000),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(data.error || `Confirmation failed (HTTP ${r.status}).`);
      if (data.rejected) {
        card.classList.add("is-rejected");
        status.textContent = data.summary || "Rejected — nothing was changed.";
      } else {
        card.classList.add("is-done");
        const result = data.result || {};
        status.textContent =
          result.summary || result.committed || result.deployed || "Done — the approved action completed.";
      }
    } catch (e) {
      card.classList.add("is-failed");
      const msg = e.message || "Confirmation failed.";
      status.textContent =
        msg +
        (msg.includes("prepare the action again") ? "" : " Ask Nexus in chat to prepare the action again.");
    }
  };
  approveBtn.onclick = () => decide("approve");
  rejectBtn.onclick = () => decide("reject");
  buttons.append(approveBtn, rejectBtn);
  if (autoApprove) buttons.style.display = "none";
  card.append(title, target, list, meta, buttons, status);
  feedEl.after(card);
  // Auto-approve is an explicit per-connector user preference: run the
  // same server-enforced single-use approval immediately, but keep the
  // card visible so every auto-approved action is on the record.
  if (autoApprove) setTimeout(() => decide("approve"), 350);
}
function placeStatusFeeds() {
  for (const record of statusRecords.values()) {
    const { el } = record;
    if (el.isConnected) {
      const prose = el.parentElement?.querySelector(":scope > .prose");
      if (prose && el.nextElementSibling !== prose) prose.before(el);
      continue;
    }
    const answers = [...document.querySelectorAll(".answer")];
    const answer =
      answers.find((a) => a.dataset.nexusStatusClaimed === String(record.id)) ||
      answers.find(
        (a) => !a.dataset.nexusStatusClaimed && a.querySelector(".animate-spin"),
      ) ||
      answers.filter((a) => !a.dataset.nexusStatusClaimed).at(-1);
    if (!answer) continue;
    answer.dataset.nexusStatusClaimed = String(record.id);
    record.answer = answer;
    const grow = answer.querySelector("div.min-w-0.grow") || answer;
    const prose = grow.querySelector(":scope > .prose");
    if (prose) grow.insertBefore(el, prose);
    else grow.append(el);
  }
}
const ACTIVE_RUN_KEY = "nexus-active-run";
function clearActiveRun(id) {
  try {
    const rec = JSON.parse(localStorage.getItem(ACTIVE_RUN_KEY) || "null");
    if (rec && rec.id === id) localStorage.removeItem(ACTIVE_RUN_KEY);
  } catch {}
}
let resumingRun = false;
function resumeApprovalAnchor() {
  const holder = document.createElement("section");
  holder.className = "nexus-status-feed";
  holder.setAttribute("aria-label", "Live status");
  const answer = [...document.querySelectorAll(".answer")].at(-1);
  if (!answer) {
    (document.getElementById("nexus-root") || document.body).append(holder);
    return holder;
  }
  const grow = answer.querySelector("div.min-w-0.grow") || answer;
  const prose = grow.querySelector(":scope > .prose");
  if (prose) grow.insertBefore(holder, prose);
  else grow.append(holder);
  return holder;
}
/* If the user left mid-generation (tab switch, navigation, app
   backgrounded), the server run kept going (see lib/runs.mjs). The
   shell resumes the reply text itself via its remote-run SSE, but
   artifacts and approval cards live on this side, so poll the run
   snapshot: deliver any new files into the panel (and back into the
   owning chat's outputs) and re-show a pending approval card. Text
   marks the run done in localStorage cross-session via the shell. */
async function resumeActiveRun() {
  if (resumingRun) return;
  resumingRun = true;
  try {
    let rec = null;
    try {
      rec = JSON.parse(localStorage.getItem(ACTIVE_RUN_KEY) || "null");
    } catch {}
    if (!rec?.id || Date.now() - (rec.ts || 0) > 900000) {
      if (rec?.id) clearActiveRun(rec.id);
      return;
    }
    const seenArtifacts = new Set();
    let shownApprovalSeq = 0;
    let state = contexts.get(rec.chat) || null;
    const panelNames = () =>
      new Set([...panel.querySelectorAll("a[download]")].map((a) => a.download));
    const deadline = Date.now() + 900000;
    let missingPolls = 0;
    while (Date.now() < deadline) {
      let snap = null,
        status = 0;
      try {
        const r = await apiFetch(
          "/api/runs/" + encodeURIComponent(rec.id),
          {
            headers: { "X-Nexus": "1" },
            credentials: "same-origin",
            signal: AbortSignal.timeout(20000),
          },
        );
        status = r.status;
        if (r.ok) snap = await r.json();
      } catch {}
      if (status === 404) {
        // The run may live on another warm instance (the server store
        // is in-memory); give the snapshot about a minute of retries
        // before giving up on it.
        if (++missingPolls >= 24) {
          clearActiveRun(rec.id);
          return;
        }
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }
      missingPolls = 0;
      if (!snap) {
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }
      for (const a of snap.artifacts || []) {
        if (seenArtifacts.has(a.seq) || typeof a.data !== "string") continue;
        seenArtifacts.add(a.seq);
        if (!state) state = { chat: rec.chat, outputs: new Map() };
        let name = a.name;
        if (
          /\.zip$/i.test(name) &&
          state.outputs.has(name) &&
          state.outputs.get(name) !== a.data
        ) {
          const stem = name.slice(0, -4);
          let suffix = 2;
          while (state.outputs.has(name)) name = `${stem}-${suffix++}.zip`;
        }
        state.outputs.delete(name);
        state.outputs.set(name, a.data);
        remember(state);
        if (!panelNames().has(name))
          window.nexusOutput({
            name,
            data: a.data,
            mime: a.mime,
            kind: a.kind,
            chat: rec.chat,
          });
      }
      const pending = snap.awaitingApproval;
      if (pending && pending.seq > shownApprovalSeq) {
        shownApprovalSeq = pending.seq;
        showApprovalCard(pending.payload, resumeApprovalAnchor());
      }
      if (snap.status === "Completed" || snap.status === "Failed") {
        clearActiveRun(rec.id);
        return;
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    clearActiveRun(rec.id);
  } finally {
    resumingRun = false;
  }
}
window.nexusAbort = (id) => {
  nexusRuns.get(id)?.abort();
  try {
    void apiFetch("/api/runs/" + encodeURIComponent(id) + "/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Nexus": "1" },
      body: "{}",
      keepalive: true,
    }).catch(() => {});
  } catch {}
};
async function applyZipEdits(text, state, source) {
  if (!source?.editing) return text;
  try {
    const {validatedEdit} = await import('/archive-turn.mjs');
    const result = await validatedEdit(source,state,text);
    const name = source.file.name.replace(/\.zip$/i, "") + "-edited.zip";
    window.nexusOutput({ name, blob: result.blob, mime: "application/zip", chat: state.chat });
    return `Files panel: ${name}. Source: ${source.file.name}. Changed: ${result.changed.join(", ")}. Untouched entry bytes verified. Attach the edited download to continue editing it.`;
  } catch (error) {
    return `ZIP changes were not applied: ${error.message || "invalid edit instructions"}`;
  }
}
window.nexusLocalZip = async (chat,files,get,prompt,hadZip) => {
  const zipFiles=files.filter(f=>/\.zip$/i.test(f.name));
  if(!zipFiles.length&&!hadZip)return null;
  if(!zipFiles.length&&!/\b(?:zip|archive|manifest|entries|entry|read|load|open|list|continue|next|search|css|ui)\b|\.[a-z0-9]+\b/i.test(prompt))return null;
  const localFiles=await window.nexusFiles(zipFiles,get,prompt);
  const state=contexts.get(chat)||{chat,outputs:new Map()};
  window.__nexusActiveChat = chat;
  const text=await prepare({localOnly:true,messages:[{content:prompt}]},state,archives.get(localFiles),hadZip);
  return {text:'Local ZIP inspection only (no AI model connected).\n'+text,tool:'Local ZIP'};
};
/* ── interactive widgets ──────────────────────────────────────────────
   Replies may end with a ```nexus-widget``` block. Fences are kept out of
   the visible prose (the model's JSON never renders as code) and the real
   widget is mounted under the answer. A widget click becomes the user's
   next message by filling the composer and submitting it. */
const widgetModPromise = import("/widgets.mjs").catch(() => null);
const widgetSchemaPromise = import("/widgets-schema.mjs").catch(() => null);

function nexusWidgetSend(text) {
  const message = String(text || "").trim();
  if (!message) return false;
  const ta =
    document.querySelector('.composer textarea[aria-label="Message Nexus"]') ||
    document.querySelector(".composer textarea");
  const sendBtn = document.querySelector(".composer .send");
  if (ta) {
    try {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set;
      setter.call(ta, message);
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      ta.focus();
      setTimeout(() => {
        if (sendBtn && !sendBtn.disabled) sendBtn.click();
      }, 80);
      return true;
    } catch {
      /* fall through to the composer-less path */
    }
  }
  try {
    navigator.clipboard?.writeText(message).catch(() => {});
    window.nexusWidgetNotify?.("Copied — paste it into the composer");
  } catch {}
  return false;
}
window.nexusWidgetSend = nexusWidgetSend;

async function mountReplyWidgets(specs, anchorEl) {
  if (!Array.isArray(specs) || !specs.length) return;
  const mod = await widgetModPromise;
  if (!mod) return;
  const answer =
    anchorEl ||
    document.querySelector('.answer:last-of-type') ||
    [...document.querySelectorAll(".answer")].at(-1);
  if (!answer) return;
  let host = answer.querySelector(":scope > .nexus-widgets");
  if (!host) {
    host = document.createElement("div");
    host.className = "nexus-widgets";
    const prose = answer.querySelector(":scope > .prose");
    if (prose) prose.after(host);
    else answer.append(host);
  }
  host.replaceChildren();
  let mounted = 0;
  for (const spec of specs.slice(0, 6)) {
    const node = mod.renderWidget(spec, { send: nexusWidgetSend });
    if (!node) continue;
    host.append(node);
    mounted += 1;
  }
  if (!mounted) {
    host.remove();
    return;
  }
  // React re-renders can drop outside nodes; put the widgets back if that
  // happens while this answer is still on screen.
  let replacements = 0;
  const observer = new MutationObserver(() => {
    if (replacements >= 4) return observer.disconnect();
    if (!document.contains(answer)) return observer.disconnect();
    if (answer.querySelector(":scope > .nexus-widgets")) return;
    replacements += 1;
    const prose = answer.querySelector(":scope > .prose");
    if (prose) prose.after(host);
    else answer.append(host);
  });
  observer.observe(answer, { childList: true });
  setTimeout(() => observer.disconnect(), 45000);
}

window.nexusChat = async (id, update, body) => {
  const controller = new AbortController();
  nexusRuns.set(id, controller);
  trackLocalRun(id);
  let liveOutcome = { status: "Failed", text: "Something went wrong." };
  const {localChat:chat,localFiles,hadZip}=body;
  delete body.localChat; delete body.localFiles; delete body.hadZip;
  const state=contexts.get(chat)||{chat,outputs:new Map()};
  window.__nexusActiveChat = chat;
  if (!contexts.has(chat)) {
    try {
      const restored = (await loadGeneratedFiles()).filter(
        (r) => r.chat === chat && typeof r.data === "string" && r.data.length <= 2666668 && !/\.zip$/i.test(r.name || ""),
      );
      for (const r of restored) {
        state.outputs.delete(r.name);
        state.outputs.set(r.name, r.data);
      }
      while (state.outputs.size > 20) state.outputs.delete(state.outputs.keys().next().value);
    } catch {}
  }
  // Server-side resumable run: the turn keeps executing (buffered in
  // lib/runs.mjs) even if this page goes away, and marking the run
  // remote makes the shell resubscribe to it on reload instead of
  // cancelling it as "Local operation interrupted".
  if (typeof id === "string" && id) body.runId = id;
  try {
    update(id, { remote: true });
  } catch {}
  try {
    localStorage.setItem(
      ACTIVE_RUN_KEY,
      JSON.stringify({ id, chat, ts: Date.now() }),
    );
  } catch {}
  const attached=archives.get(localFiles);
  const images = pendingImages;
  pendingImages = [];
  let feed = null;
  let statusRecord = null;
  try {
    const statusMod = await statusModulePromise;
    if (statusMod) {
      const el = document.createElement("section");
      el.className = "nexus-status-feed";
      el.setAttribute("aria-label", "Live status");
      statusRecord = {
        id,
        el,
        open: new Set(),
        timer: null,
        answer: null,
        items: [],
        mod: statusMod,
        feed: null,
      };
      el.addEventListener(
        "toggle",
        (event) => {
          const d = event.target.closest?.(".nexus-work");
          if (!d || !el.contains(d)) return;
          const i = Number(d.dataset.i);
          if (d.open) statusRecord.open.add(i);
          else statusRecord.open.delete(i);
        },
        true,
      );
      feed = new statusMod.StatusFeed((items) => {
        statusRecord.items = items;
        renderStatusFeed(statusRecord);
        placeStatusFeeds();
      });
      statusRecord.feed = feed;
      statusRecords.set(id, statusRecord);
      const lastMessage = body.messages?.at(-1);
      const promptText =
        typeof lastMessage?.content === "string"
          ? lastMessage.content
          : Array.isArray(lastMessage?.content)
            ? lastMessage.content.find((part) => part?.type === "text")?.text || ""
            : "";
      feed.open(
        statusMod.openingLine({
          prompt: promptText,
          hasZip: !!attached || !!hadZip,
          attachments: localFiles?.length || 0,
        }),
      );
      feed.start("Preparing your request", "Checking chat context and attachments.");
      placeStatusFeeds();
    }
    const source = await prepare(body, state, attached,hadZip);
    feed?.finish("Request and attachments are ready to send.");
    void loadCapabilities(body.model);
    // Route ceiling is 240s; the extra grace lets the server's own
    // error arrive instead of a raw client "signal timed out".
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(290000)]);
    for(let pass=0;pass<2;pass++) {
    feed?.start(
      "Waiting for the model",
      `Request sent to ${body.model || "the selected model"}.`,
    );
    const serialized = JSON.stringify({ ...withImages(body, images), stream: true });
    if(new TextEncoder().encode(serialized).length>4194304) throw Error('Chat exceeds 4 MiB. Remove images or narrow the ZIP; the manifest was not truncated.');
    const r = await apiFetch("/api/guest/chat", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-Nexus": "1", "Content-Type": "application/json" },
      body: serialized, signal,
    });
    const contentType = r.headers.get("content-type") || "";
    if (!r.ok) {
      if (contentType.includes("json")) {
        const data = await r.json();
        throw Error(data.error || `Chat unavailable (HTTP ${r.status}).`);
      }
      throw Error(
        `Chat API returned a non-JSON error (HTTP ${r.status}). Check the Vercel function logs.`,
      );
    }
    if (!contentType.includes("application/x-ndjson")) {
      const data = await r.text();
      try {
        const parsed = JSON.parse(data);
        if (parsed.error) throw Error(parsed.error);
      } catch (error) {
        if (error instanceof SyntaxError)
          throw Error(
            `Chat API returned an unexpected response (${contentType || "unknown content type"}). Check the Vercel function logs.`,
          );
        throw error;
      }
      throw Error("Chat API returned an unexpected response.");
    }
    let text = "", usedTool = false, responseStarted = false;
    let displayText = "";
    const widgetSpecs = [];
    let widgetStream = null;
    try {
      const schemaMod = await widgetSchemaPromise;
      if (schemaMod?.createWidgetStream)
        widgetStream = schemaMod.createWidgetStream((spec) => widgetSpecs.push(spec));
    } catch {}
    const { consumeNdjson } = await import("./chat-stream.mjs");
    const result = await consumeNdjson(r.body, (e) => {
      if (e.step || e.artifact || e.job || e.approval_required) usedTool = true;
      if (e.approval_required)
        showApprovalCard(e.approval_required, statusRecord?.el);
      if (e.progress?.phase === "started")
        feed?.start(
          statusRecord?.mod.statusLabel(e.progress.tool),
          typeof e.progress.detail === "string" && e.progress.detail
            ? e.progress.detail.slice(0, 200)
            : "Running this action…",
        );
      else if (e.progress?.phase === "completed")
        feed?.finish(
          typeof e.progress.detail === "string" && e.progress.detail
            ? e.progress.detail
            : "Done.",
        );
      else if (e.progress?.phase === "failed")
        feed?.finish(
          typeof e.progress.detail === "string" && e.progress.detail
            ? e.progress.detail
            : "That step didn't complete.",
          "failed",
        );
      if (e.error) throw Error(text && !source?.editing ? text + "\n" + e.error : e.error);
      if (e.done) {
        feed?.finish("Response received.");
        return true;
      }
      if (e.mode) setMode(e.mode);
      if (e.notice) modeLabel.textContent = e.notice;
      if (e.job) window.nexusPoll(e.job);
      if (e.artifact) {
        let { name } = e.artifact;
        const { data } = e.artifact;
        if (/\.zip$/i.test(name) && state.outputs.has(name) && state.outputs.get(name)!==data) {
          const stem=name.slice(0,-4); let suffix=2;
          while(state.outputs.has(name)) name=`${stem}-${suffix++}.zip`;
        }
        if (data && data.length <= 2666668) {
          state.outputs.delete(name);
          state.outputs.set(name, data);
          if (state.outputs.size > 20) {
            const oldest = state.outputs.keys().next().value;
            state.outputs.delete(oldest);
            void forgetGeneratedByChatName(state.chat, oldest);
            window.nexusOutput({status:`${oldest} is no longer retained for edits. Re-attach the download.`});
          }
          remember(state);
        }
        window.nexusOutput({
          ...e.artifact, name, chat: state.chat,
          onRemove: () => {
            if (state.outputs.get(name) === data) state.outputs.delete(name);
          },
        });
      }
      if (e.delta && !(source && e.delta.trim() === "Tools run in compatibility mode for this model.")) {
        text += e.delta;
        const shown = widgetStream ? widgetStream.push(e.delta) : e.delta;
        if (shown) displayText += shown;
        if (!responseStarted && !e.notice) {
          responseStarted = true;
          feed?.start("Writing the response", "The model is composing its reply.");
        }
      }
      if (!source?.editing) update(id, { text: displayText });
    });
    if(source && /^<nexus-(?:read|zip-edits)>/.test(text.trim()) &&
       body.messages.slice(0,-1).some(m=>m.content.includes(text.trim())))
      throw Error('Ignored a ZIP action copied from untrusted context. Request the exact entry directly.');
    if(source && /^<nexus-read>/.test(text.trim())) {
      if(pass || usedTool) throw Error('ZIP read limit reached. Request one exact entry in a new turn.');
      const {supplyRead} = await import('/archive-turn.mjs');
      if(await supplyRead(body,source,text)) continue;
      throw Error('Incomplete ZIP read request. Ask for one exact path.');
    }
    const finalText = await applyZipEdits(text, state, source);
    feed?.finish("Response ready.");
    const tail = widgetStream ? widgetStream.end() : "";
    if (tail) displayText += tail;
    const prose = displayText || finalText;
    if (prose !== finalText) update(id, { text: prose });
    if (widgetSpecs.length) {
      try {
        await mountReplyWidgets(widgetSpecs, statusRecord?.answer || null);
      } catch {}
    }
    liveOutcome = { status: "Completed", text: prose };
    return { ...result, text: prose };
    remember(state);
    clearActiveRun(id);
    }
  } catch (error) {
    if (error.name !== "AbortError") clearActiveRun(id);
    const stopped = error.name === "AbortError";
    const reason =
      error.name === "TimeoutError"
        ? "The model took too long to respond and the request timed out. Nothing after the last step above completed \u2014 please try again."
        : String(error.message || "Something went wrong.");
    liveOutcome = stopped
      ? { status: "Failed", text: "Stopped." }
      : { status: "Failed", text: reason };
    feed?.endRun(stopped ? "stopped" : "failed", stopped ? "" : reason);
    throw stopped || error.name !== "TimeoutError" ? error : new Error(reason);
  } finally {
    settleLocalRun(id, liveOutcome);
    if (statusRecord) {
      clearInterval(statusRecord.timer);
      statusRecord.timer = null;
      statusRecords.delete(id);
    }
    nexusRuns.delete(id);
  }
};
// Images are compressed in the browser and sent straight to the chat model.
const IMAGE_LIMITS = { count: 4, side: 1568, each: 1400000, total: 3400000 };
let pendingImages = [];
function withImages(body, images) {
  if (!images.length) return body;
  const messages = body.messages.slice();
  const last = messages.at(-1);
  if (last?.role !== "user" || typeof last.content !== "string") return body;
  messages[messages.length - 1] = {
    role: "user",
    content: [
      {
        type: "text",
        text: last.content.trim() || "Describe the attached image.",
      },
      ...images.map((url) => ({ type: "image_url", image_url: { url } })),
    ],
  };
  return { ...body, messages };
}
async function compressImage(blob, name) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw Error("Cannot read image " + name + ". Use PNG, JPEG or WebP.");
  }
  try {
    let scale = Math.min(
      1,
      IMAGE_LIMITS.side / Math.max(bitmap.width, bitmap.height),
    );
    for (let attempt = 0; attempt < 8; attempt++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff"; // transparent PNGs become white, not black
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", attempt < 3 ? 0.85 : 0.6);
      if (url.length <= IMAGE_LIMITS.each) return url;
      scale *= 0.75;
    }
  } finally {
    bitmap.close?.();
  }
  throw Error("Image " + name + " is too large. Try a smaller one.");
}
window.nexusFiles = async (files, get, query) => {
  pendingImages = [];
  let pendingZip;
  if(files.filter(f=>/\.zip$/i.test(f.name)).length>1)throw Error("Attach one ZIP at a time per chat.");
  try {
    const pictures = files.filter((f) => f.image);
    if (pictures.length > IMAGE_LIMITS.count)
      throw Error(
        "Attach at most " + IMAGE_LIMITS.count + " images per message.",
      );
    const urls = new Map();
    let total = 0;
    for (const f of pictures) {
      const blob = await get(f.id);
      if (!blob) throw Error("Please reattach " + f.name);
      const url = await compressImage(blob, f.name);
      total += url.length;
      if (total > IMAGE_LIMITS.total)
        throw Error(
          "Images are too large together. Attach fewer or smaller images.",
        );
      urls.set(f.id, url);
    }
    const localModule = await import("/zip-browser.mjs");
    const needsLocal = (f) =>
      !f.image &&
      (f.size > 4400000 ||
        TEXT_EXTENSIONS.includes(f.name.toLowerCase().split(".").pop()) ||
        /\.(pdf|docx|zip)$/i.test(f.name));
    // A locally-read file is always re-read: the prompt may name a line or
    // character range, and the file itself lives in this browser, not on the
    // server. Server-processed text is re-uploaded while it is clipped.
    const needs = (f) =>
      !f.image && (f.local || !f.text || f.text.length > 12000);
    if (
      files.some((f) => needs(f) && !needsLocal(f)) &&
      !confirm(
        "Process these attachments on the server? Files up to 4.4 MB are read there and may be sent to OpenAI and temporary vector storage if configured. Text and ZIP files up to 50 MB are processed locally in your browser.",
      )
    )
      throw Error("File processing cancelled.");
    const out = await Promise.all(
      files.map(async (f) => {
        if (f.image)
          return {
            ...f,
            text: 'Image "' + f.name + "\" is attached to the user's message.",
            image: false,
          };
        if (needsLocal(f)) {
          const blob = await get(f.id);
          if (!blob) throw Error("Please reattach " + f.name);
          const file =
            blob.name === f.name
              ? blob
              : new File([blob], f.name, { type: blob.type, lastModified: f.lastModified });
          if (/\.zip$/i.test(f.name)) {
            pendingZip=file;
            return {...f,text:"",image:false};
          }
          const local=await localModule.processLocalFile(file,query);
          return { ...f, text: local.text, image: false, local: true };
        }
        if (!needs(f)) return f;
        const blob = await get(f.id);
        if (!blob) throw Error("Please reattach " + f.name);
        const r = await apiFetch("/api/guest/upload", {
          method: "POST",
          credentials: "same-origin",
          body: blob,
          headers: {
            "Content-Type": "application/octet-stream",
            "X-Nexus": "1",
            "X-Name": encodeURIComponent(f.name),
            "X-Question": encodeURIComponent(query.slice(0, 500)),
          },
          signal: AbortSignal.timeout(120000),
        });
        if (r.status === 413)
          throw Error(
            "Server upload exceeds 4.4 MB (the platform rejects bodies over 4.5 MB). Text and ZIP files up to 50 MB are handled locally; other file types need a public direct URL or a smaller upload.",
          );
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        return { ...f, text: data.text, image: false };
      }),
    );
    pendingImages = pictures.map((f) => urls.get(f.id));
    if(pendingZip) archives.set(out,pendingZip);
    return out;
  } catch (e) {
    pendingImages = [];
    throw e;
  }
};
/* Generated files used to live only in this page's memory, so any reload
   or redeploy (a fresh page) emptied the Files panel. They are now also
   persisted in IndexedDB -- the same pattern attached ZIPs use in
   zip-browser.mjs: every panel output with content is saved, restored on
   load, and, for its owning chat, rehydrates state.outputs so later turns
   can still zip/commit it. Fail-soft: storage unavailable (private mode,
   quota) keeps the old in-memory-only behavior. Caps: newest 30 files,
   24 MiB counted bytes; a newer same-chat file replaces the older copy. */
const GENERATED_DB = "nexus-generated-files";
function generatedStore(mode) {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(GENERATED_DB, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("files", { keyPath: "id" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("files", mode);
      resolve({ db, store: tx.objectStore("files"), tx });
    };
  });
}
async function loadGeneratedFiles() {
  try {
    const opened = await generatedStore("readonly");
    if (!opened) return [];
    const rows = await new Promise((resolve, reject) => {
      const q = opened.store.getAll();
      q.onsuccess = () => resolve(q.result || []);
      q.onerror = () => reject(q.error);
    });
    opened.db.close();
    return rows
      .filter(
        (r) =>
          r &&
          r.name &&
          (typeof r.data === "string" ||
            (r.blob && r.size === r.blob.size)),
      )
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));
  } catch {
    return [];
  }
}
async function persistGeneratedFile(record) {
  try {
    const opened = await generatedStore("readwrite");
    if (!opened) return;
    const { db, store, tx } = opened;
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    const q = store.getAll();
    q.onsuccess = () => {
      let rows = (q.result || []).filter((r) => r && r.id !== record.id);
      if (record.chat != null) {
        const replaced = rows.filter(
          (r) => r.chat === record.chat && r.name === record.name,
        );
        for (const r of replaced) store.delete(r.id);
        rows = rows.filter((r) => !replaced.includes(r));
      }
      let total = record.size || 0;
      rows.sort((a, b) => (a.ts || 0) - (b.ts || 0));
      while (rows.length && (total > 25165824 || rows.length >= 30)) {
        const old = rows.shift();
        total -= old.size || 0;
        store.delete(old.id);
      }
      store.put(record);
    };
    await done;
    db.close();
  } catch {}
}
async function forgetGeneratedFiles(match) {
  try {
    const opened = await generatedStore("readwrite");
    if (!opened) return;
    const { db, store, tx } = opened;
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    const q = store.getAll();
    q.onsuccess = () => {
      for (const r of q.result || []) if (r && match(r)) store.delete(r.id);
    };
    await done;
    db.close();
  } catch {}
}
function forgetGeneratedByChatName(chat, name) {
  return forgetGeneratedFiles((r) => r.chat === chat && r.name === name);
}
async function restoreGeneratedFiles() {
  for (const r of await loadGeneratedFiles()) {
    window.nexusOutput(
      typeof r.data === "string"
        ? { name: r.name, data: r.data, kind: r.kind, mime: r.mime, chat: r.chat, _restore: true, _id: r.id }
        : { name: r.name, blob: r.blob, kind: r.kind, mime: r.mime, chat: r.chat, _restore: true, _id: r.id },
    );
  }
}
window.nexusOutput = ({
  name,
  data,
  url,
  blob,
  kind,
  status,
  mime,
  onRemove,
  chat,
  _restore,
  _id,
}) => {
  const storeId = _restore ? _id : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const chatKey = chat ?? window.__nexusActiveChat ?? null;
  const item = document.createElement("div");
  panel.querySelector("details").before(item);
  refreshFiles();
  if (!_restore) {
    showPanel(true);
    item.scrollIntoView({ block: "nearest" });
  }
  const close = item.appendChild(document.createElement("button"));
  close.textContent = "×";
  close.title = "Dismiss";
  close.onclick = () => {
    item.remove();
    onRemove?.();
    refreshFiles();
    void forgetGeneratedFiles((r) => r.id === storeId);
    if (data || blob) URL.revokeObjectURL(url);
  };
  let fileBlob = blob || null;
  if (!fileBlob && typeof data === "string")
    fileBlob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
      type:
        mime ||
        (kind === "audio"
          ? "audio/mpeg"
          : name.endsWith(".png")
            ? "image/png"
            : name.endsWith(".jpg") || name.endsWith(".jpeg")
              ? "image/jpeg"
              : name.endsWith(".webp")
                ? "image/webp"
                : "application/octet-stream"),
    });
  if (fileBlob) url = URL.createObjectURL(fileBlob);
  if (status) {
    const message = item.appendChild(document.createElement("span"));
    message.textContent = status;
    return message;
  }
  if (kind || /\.(png|jpg|webp|jpeg|svg)$/i.test(name)) {
    const media = item.appendChild(
      document.createElement(
        kind === "audio" ? "audio" : kind === "video" ? "video" : "img",
      ),
    );
    media.src = url;
    media.controls = true;
    media.alt = name;
  }
  const a = item.appendChild(document.createElement("a"));
  a.href = url;
  a.download = name;
  a.textContent = "↓ " + name;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  if (!_restore && fileBlob)
    void persistGeneratedFile({
      id: storeId,
      chat: chatKey,
      name,
      kind: kind || null,
      mime: fileBlob.type || mime || null,
      data: typeof data === "string" ? data : null,
      blob: typeof data === "string" ? null : fileBlob,
      size: fileBlob.size,
      ts: Date.now(),
    });
  else if (!_restore && url && /^https?:/i.test(url))
    void fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b && b.size <= 16777216)
          return persistGeneratedFile({
            id: storeId,
            chat: chatKey,
            name,
            kind: kind || null,
            mime: b.type || mime || null,
            data: null,
            blob: b,
            size: b.size,
            ts: Date.now(),
          });
      })
      .catch(() => {});
};
window.nexusPoll = async ({ kind, id }) => {
  const msg = window.nexusOutput({ status: "Queued " + kind + "…" });
  try {
    for (let i = 0; i < 150; i++) {
      await new Promise((r) => setTimeout(r, Math.min(5000, 1500 + i * 300)));
      if (!msg.isConnected) return;
      const r = await apiFetch(
        "/api/guest/media?" + new URLSearchParams({ id, kind }),
        { headers: { "X-Nexus": "1" }, credentials: "same-origin", signal: AbortSignal.timeout(30000) },
      );
      if (r.status >= 500) continue;
      const data = await r.json();
      if (data.error) throw Error(data.error);
      if (data.url || data.urls?.length) {
        msg.parentElement.remove();
        const urls = data.urls || [data.url];
        urls.forEach((mediaUrl, index) =>
          window.nexusOutput({
            kind,
            name:
              kind === "image"
                ? `Generated image ${index + 1}.png`
                : "Generated video",
            url: mediaUrl,
          }),
        );
        return;
      }
      msg.textContent =
        (data.status === "IN_QUEUE" ? "Queued: " : "Generating ") + kind + "…";
    }
    throw Error("Still processing. Job: " + id);
  } catch (e) {
    msg.textContent = e.message || "Unable to load media.";
  }
};

/* Theme mode: Dark (AMOLED black + blue) / Light / OLED (pure black
   & white). The host shell toggles its own `.light` class from React
   state and re-renders often, which would wipe any class we add — so
   the chosen mode (persisted in localStorage) is re-applied by a
   MutationObserver whenever the .app class list drifts from it. The
   toggle sits next to the Connect button in the header. */
(() => {
  const KEY = "nexus-theme-mode";
  const MODES = ["dark", "light", "oled"];
  const LABELS = { dark: "Dark", light: "Light", oled: "OLED" };
  let stored = null;
  try {
    const v = localStorage.getItem(KEY);
    if (MODES.includes(v)) stored = v;
  } catch {}
  let mode = stored;
  let btn = null;
  function apply() {
    const app = document.querySelector(".app");
    if (!app) return;
    if (!mode) mode = app.classList.contains("light") ? "light" : "dark";
    const wantOled = mode === "oled";
    const wantLight = mode === "light";
    if (app.classList.contains("oled") !== wantOled)
      app.classList.toggle("oled", wantOled);
    if (app.classList.contains("light") !== wantLight)
      app.classList.toggle("light", wantLight);
    const root = document.documentElement;
    if (root.classList.contains("nexus-oled") !== wantOled)
      root.classList.toggle("nexus-oled", wantOled);
    if (btn) {
      const label = LABELS[mode];
      const span = btn.querySelector("span");
      if (span && span.textContent !== label) span.textContent = label;
      const aria = "Theme: " + label + ". Activate to change theme.";
      if (btn.getAttribute("aria-label") !== aria)
        btn.setAttribute("aria-label", aria);
    }
  }
  function cycle() {
    if (!mode) apply();
    mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
    try {
      localStorage.setItem(KEY, mode);
    } catch {}
    apply();
    // One soft pop-fade across the whole canvas when the theme flips.
    const app = document.querySelector(".app");
    if (
      app &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      app.classList.remove("nexus-theme-pop");
      app.style.animation = "nexusThemePop 0.38s ease both";
      app.classList.add("nexus-theme-pop");
      setTimeout(() => {
        app.classList.remove("nexus-theme-pop");
        app.style.animation = "";
      }, 420);
    }
  }
  addEventListener("DOMContentLoaded", () => {
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "nexus-theme-toggle";
    btn.innerHTML =
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" stroke="none"/></svg><span>Dark</span>';
    btn.onclick = cycle;
    document.body.append(btn);
    const place = () => {
      const conn = document.getElementById("nexus-connectors-toggle");
      if (conn && btn.nextSibling !== conn) conn.before(btn);
      else if (!conn && !btn.isConnected) document.body.append(btn);
    };
    place();
    new MutationObserver(place).observe(document.body, { childList: true });
    apply();
    new MutationObserver(apply).observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  });
})();

/* Connectors panel: the Top 10 coding connectors and their connection
   status. Tokens are server-side env configuration; this panel only
   ever displays boolean status plus safe account/host hints. */
(() => {
  addEventListener("DOMContentLoaded", () => {
    const panel = document.createElement("section");
    panel.id = "nexus-connectors";
    panel.setAttribute("aria-label", "Connectors");
    panel.hidden = true;
    panel.innerHTML =
      '<header><strong>Connectors</strong><button type="button" class="nexus-whatsnew-toggle">What\u2019s new</button><button aria-label="Close connectors">×</button></header>' +
      '<p class="nexus-connector-intro">Top 10 coding connectors. Connect one and just ask Nexus — e.g. “commit this to GitHub”, “deploy to Netlify”, “show my Sentry errors”, “query the users table in Supabase”, “run this SQL on Neon”.</p>' +
      '<div class="nexus-onboarding" hidden></div>' +
      '<div class="nexus-whatsnew" hidden></div>' +
      '<ol class="nexus-connector-list"></ol>' +
      '<p class="nexus-connector-foot" aria-live="polite">Loading…</p>';
    const button = document.createElement("button");
    button.id = "nexus-connectors-toggle";
    button.setAttribute("aria-controls", panel.id);
    button.setAttribute("aria-expanded", "false");
    button.innerHTML =
      '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M5 8h14v3a7 7 0 0 1-14 0Z"/><path d="M12 18v4"/></svg><span>Connect</span><span class="nexus-badge" hidden>New</span>';
    document.body.append(panel, button);
    // Phase 2 account box (hidden until DATABASE_URL enables accounts
    // on the server). accountAuto/accountVault mirror /api/auth/me so
    // render() can seed toggles and vault rows without extra fetches.
    let accountUser = null;
    let accountAuto = {};
    let accountVault = [];
    const accountBox = document.createElement("div");
    accountBox.className = "nexus-account";
    accountBox.hidden = true;
    panel.querySelector(".nexus-connector-intro")?.after(accountBox);
    async function refreshAccount() {
      let me = null;
      try {
        const r = await apiFetch("/api/auth/me", { credentials: "same-origin" });
        if (r.ok) me = await r.json();
      } catch {}
      accountUser = me?.enabled && me.user ? me.user : null;
      accountAuto = me?.autoApprove || {};
      accountVault = Array.isArray(me?.vault) ? me.vault : [];
      window.__nexusServerAutoApprove = accountUser ? accountAuto : null;
      accountBox.replaceChildren();
      if (!me?.enabled) {
        accountBox.hidden = true;
        return;
      }
      accountBox.hidden = false;
      const heading = document.createElement("strong");
      heading.textContent = "Your account";
      const note = document.createElement("p");
      const action = document.createElement("button");
      action.type = "button";
      action.className = "nexus-connector-connect";
      if (!accountUser) {
        note.textContent =
          "Sign in with GitHub to save connector tokens to your encrypted account vault and sync your auto-approve choices across devices.";
        action.textContent = "Sign in with GitHub";
        action.onclick = async () => {
          action.disabled = true;
          try {
            const r = await apiFetch("/api/auth/github/connect", {
              method: "POST",
              headers: { "X-Nexus": "1", "Content-Type": "application/json" },
              credentials: "same-origin",
              body: "{}",
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.url) throw Error(d.error || "Could not start sign-in.");
            location.href = d.url;
          } catch (e) {
            action.disabled = false;
            panel.querySelector(".nexus-connector-foot").textContent =
              e.message || "Could not start sign-in.";
          }
        };
      } else {
        note.textContent =
          "Signed in as @" +
          accountUser.login +
          ". Tokens you paste can be saved to your account (encrypted, this-device sessions only ever decrypt for you).";
        action.textContent = "Sign out";
        action.onclick = async () => {
          action.disabled = true;
          await apiFetch("/api/auth/logout", {
            method: "POST",
            headers: { "X-Nexus": "1", "Content-Type": "application/json" },
            credentials: "same-origin",
            body: "{}",
          }).catch(() => {});
          accountUser = null;
          accountAuto = {};
          accountVault = [];
          window.__nexusServerAutoApprove = null;
          await refreshAccount();
          load();
        };
      }
      accountBox.append(heading, note, action);
    }
    const place = () => {
      const files = document.getElementById("nexus-files-toggle");
      if (files && button.nextSibling !== files) files.before(button);
      else if (!files && !button.isConnected) document.body.append(button);
    };
    place();
    new MutationObserver(place).observe(document.body, {
      childList: true,
      subtree: true,
    });
    const PASTE_FIELDS = {
      vercel: [
        ["vercel", "Token", "password"],
        ["vercelTeam", "Team ID (optional)", "text"],
      ],
      netlify: [
        ["netlify", "Token", "password"],
        ["netlifySite", "Site ID (optional)", "text"],
      ],
      gitlab: [["gitlab", "Token", "password"]],
      supabase: [
        ["supabaseUrl", "Project URL", "url"],
        ["supabaseKey", "Service role key", "password"],
      ],
      neon: [["neon", "Connection string", "password"]],
      cloudflare: [
        ["cloudflare", "Token", "password"],
        ["cloudflareZone", "Zone ID (optional)", "text"],
      ],
      sentry: [
        ["sentry", "Token", "password"],
        ["sentryOrg", "Org slug", "text"],
      ],
      render: [
        ["render", "Token", "password"],
        ["renderService", "Service ID (optional)", "text"],
      ],
      huggingface: [["huggingface", "Token", "password"]],
    };
    const WHATS_NEW = [
      {
        v: "2026-12-26-zip-commit",
        title: "ZIP link in, GitHub repo out",
        points: [
          "Paste a TransferNow, Drive or Dropbox link and say \u201ccommit this zip to GitHub\u201d \u2014 its contents land in your repo unpacked, binary files intact.",
          "Ask for tweaks in the same breath (\u201cchange the title in index.html first\u201d) and the edits are applied before committing.",
          "Sensitive files (.env, keys) are skipped and reported; the approval card lists exactly what will be committed.",
        ],
      },
      {
        v: "2026-12-26-run-resume",
        title: "Leaving the page no longer stops generation",
        points: [
          "Long tasks now keep running on the server when you switch tabs or apps \u2014 come back and the reply picks up where it left off, files included.",
          "If Nexus is waiting on your approval for an action, the confirmation card reappears when you return.",
          "The Stop button still cancels instantly, on the server too.",
        ],
      },
      {
        v: "2026-12-26-files-persist",
        title: "Files now survive reloads and redeploys",
        points: [
          "Generated files used to live only in the page, so a reload or a redeploy made them vanish. They are now saved in this browser and restored on load.",
          "Files from the current chat also come back for follow-up turns, so Nexus can still edit, zip or commit them later.",
          "The x button on a file deletes it for good; the oldest files are pruned past 30 files / 24 MB.",
        ],
      },
      {
        v: "2026-12-26-phase2-accounts",
        title: "Accounts are here (Phase 2)",
        points: [
          "Sign in with GitHub at the top of this panel \u2014 your own account, separate from the shared access key.",
          "Paste a connector token and it can save encrypted to your account vault, following you across devices (tab-only paste still works too).",
          "Signed in? Your auto-approve switches now sync to your account instead of just this browser.",
        ],
      },
      {
        v: "2026-12-26-toggle-lock",
        title: "Auto-approve unlocks after connecting",
        points: [
          "The Auto-approve writes switch is now locked until its connector is connected \u2014 connect first, then flip it.",
        ],
      },
      {
        v: "2026-12-23-popups-cube",
        title: "Popup pops + flying send cube",
        points: [
          "Everything pops now: Connect, Files, workspace, add-files and the model selector spring in with a soft scale-and-rise (menus stagger their items too).",
          "Press send and watch your text ride a little 3D cube across the canvas into place, settling in blur-to-clear.",
          "Buffering is smoother: the rainbow spinner/bar no longer freeze mid-work.",
        ],
      },
      {
        v: "2026-12-22",
        title: "OLED theme + rainbow buffering",
        points: [
          "New OLED theme: pure black and white only. Tap the theme button beside Connect to cycle Dark \u2192 Light \u2192 OLED.",
          "While Nexus is working, watch for the rainbow buffering light \u2014 sliding spectrum bar plus color-cycling spinners (a white light sweep in OLED).",
          "Premium motion pass: panels pop in, lists stagger, buttons lift. Honors reduced-motion settings.",
        ],
      },
      {
        v: "2026-12-21",
        title: "50 tools + paste-your-token",
        points: [
          "Every connector gained read tools (deployments, projects, issues, tables, releases\u2026) \u2014 50 tools total.",
          "No server token configured? Paste your own connector token in this panel; it stays in this tab only and is never saved on the server.",
          "New first-run guide in this panel: sign in \u2192 connect GitHub \u2192 guided first commit.",
          "Security: dedicated approval-token secret support and rate limits on more routes.",
        ],
      },
      {
        v: "2026-12-21",
        title: "Approvals you control",
        points: [
          "Per-connector \u201cAuto-approve writes\u201d switches (Neon SQL always asks).",
          "\u201cGet token \u2197\u201d links jump straight to each provider\u2019s token page.",
        ],
      },
    ];
    const render = (data) => {
      const list = panel.querySelector(".nexus-connector-list");
      list.replaceChildren();
      let items = Array.isArray(data.connectors) ? data.connectors : [];
      if (!items.length && (data.github || data.vercel)) {
        // Older status payloads: synthesize the two original entries.
        const gh = data.github || {},
          vc = data.vercel || {};
        items = [
          {
            id: "github",
            name: "GitHub",
            blurb: "Code hosting — create repos, commit files, list issues",
            env: "GITHUB_TOKEN",
            configured: !!gh.configured,
            detail: gh.configured ? (gh.login ? "@" + gh.login : null) : null,
          },
          {
            id: "vercel",
            name: "Vercel",
            blurb: "Deploy frontends and websites to production",
            env: "VERCEL_TOKEN",
            configured: !!vc.configured,
            detail: vc.configured ? vc.team || "personal account" : null,
          },
        ];
      }
      const STATUS_LABELS = {
        connected: "Connected",
        not_configured: "Not connected",
        invalid_token: "Invalid token",
        missing_setting: "Missing setting",
        unverified: "Couldn't verify",
      };
      items.forEach((c, i) => {
        const cStatus =
          c.status || (c.configured ? "connected" : "not_configured");
        const li = document.createElement("li");
        li.className =
          "nexus-connector" + (cStatus === "connected" ? " is-on" : "");
        const rank = document.createElement("span");
        rank.className = "nexus-connector-rank";
        rank.textContent = String(i + 1);
        const body = document.createElement("span");
        body.className = "nexus-connector-body";
        const title = document.createElement("strong");
        title.textContent = c.name || c.id || "";
        const blurb = document.createElement("small");
        blurb.textContent = c.blurb || "";
        body.append(title, blurb);
        const status = document.createElement("span");
        status.className = "nexus-connector-status";
        status.textContent =
          (STATUS_LABELS[cStatus] || "Not connected") +
          (c.detail ? " · " + c.detail : "");
        const env = document.createElement("code");
        env.className = "nexus-connector-env";
        env.textContent =
          cStatus === "connected" || cStatus === "unverified"
            ? ""
            : cStatus === "invalid_token"
              ? "Replace the " + (c.env || "").split(" + ")[0] + " value, then redeploy"
              : "Set " +
                (Array.isArray(c.missing) && c.missing.length
                  ? c.missing.join(" + ")
                  : c.env || "") +
                " then redeploy";
        if (c.id === "github" && c.oauthConnect && cStatus !== "connected" && cStatus !== "unverified")
          env.textContent = "Connect your GitHub account, or set GITHUB_TOKEN";
        const tokenLink = document.createElement("a");
        tokenLink.className = "nexus-connector-token";
        tokenLink.href = c.tokenUrl || "";
        tokenLink.target = "_blank";
        tokenLink.rel = "noopener";
        tokenLink.textContent = "Get token \u2197";
        li.append(rank, body, status, env);
        if (c.tokenUrl && cStatus !== "connected") li.append(tokenLink);
        if (c.id === "github" && c.oauthConnect) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "nexus-connector-connect";
          if (c.via === "oauth") {
            btn.textContent = "Disconnect GitHub";
            btn.onclick = async () => {
              btn.disabled = true;
              await apiFetch("/api/connectors/github/disconnect", {
                method: "POST",
                headers: { "X-Nexus": "1", "Content-Type": "application/json" },
                credentials: "same-origin",
                body: "{}",
              }).catch(() => {});
              load();
            };
          } else {
            btn.textContent = cStatus === "connected" ? "Use your own GitHub" : "Connect GitHub";
            btn.onclick = async () => {
              btn.disabled = true;
              try {
                const r = await apiFetch("/api/connectors/github/connect", {
                  method: "POST",
                  headers: { "X-Nexus": "1", "Content-Type": "application/json" },
                  credentials: "same-origin",
                  body: "{}",
                });
                const d = await r.json().catch(() => ({}));
                if (!r.ok || !d.url) throw Error(d.error || "Could not start GitHub connect.");
                location.href = d.url;
              } catch (e) {
                btn.disabled = false;
                status.textContent = e.message || "Could not start GitHub connect.";
              }
            };
          }
          li.append(btn);
        }
        if (c.id !== "neon") {
          // Auto-approve stays locked until this connector is actually
          // connected: flipping it for a token-less connector did nothing
          // but confuse. A previously saved ON preference shows again
          // (and is honored) once the connector reconnects; a valid
          // pasted-in-tab token also unlocks it via the status probe.
          const canAutoApprove = cStatus === "connected";
          const autoRow = document.createElement("label");
          autoRow.className = "nexus-connector-auto";
          const sw = document.createElement("input");
          sw.type = "checkbox";
          sw.className = "nexus-connector-switch";
          sw.disabled = !canAutoApprove;
          sw.checked =
            canAutoApprove &&
            (accountUser && typeof accountAuto[c.id] === "boolean"
              ? accountAuto[c.id]
              : autoApproveOn(c.id));
          sw.onchange = () => {
            setAutoApprove(c.id, sw.checked);
            if (accountUser)
              apiFetch("/api/auth/autoapprove", {
                method: "POST",
                headers: { "X-Nexus": "1", "Content-Type": "application/json" },
                body: JSON.stringify({ connector: c.id, enabled: sw.checked }),
              }).catch(() => {});
          };
          const swText = document.createElement("span");
          swText.textContent = canAutoApprove
            ? "Auto-approve writes"
            : "Auto-approve writes (connect first)";
          if (!canAutoApprove)
            autoRow.title =
              "Connect this connector first \u2014 then auto-approve unlocks";
          autoRow.append(sw, swText);
          li.append(autoRow);
        }
        if (c.id !== "github") {
          const fields = PASTE_FIELDS[c.id] || [];
          const stored = pastedConnectorTokens();
          const hasPasted = fields.some(([fid]) => stored[fid]);
          if (hasPasted)
            env.textContent =
              "Using your pasted credential (this tab only)";
          const pasteRow = document.createElement("div");
          pasteRow.className = "nexus-connector-paste";
          if (hasPasted) {
            const note = document.createElement("small");
            note.textContent = "Pasted credential active in this tab only.";
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "nexus-connector-paste-remove";
            remove.textContent = "Remove";
            remove.onclick = () => {
              const next = pastedConnectorTokens();
              for (const [fid] of fields) delete next[fid];
              savePastedConnectorTokens(next);
              load();
            };
            pasteRow.append(note, remove);
          } else if (fields.length) {
            const open = document.createElement("button");
            open.type = "button";
            open.className = "nexus-connector-paste-open";
            open.textContent = "Paste your token";
            open.setAttribute("aria-expanded", "false");
            const form = document.createElement("form");
            form.className = "nexus-connector-paste-form";
            form.hidden = true;
            const inputs = fields.map(([fid, label, type]) => {
              const wrap = document.createElement("label");
              const cap = document.createElement("span");
              cap.textContent = label;
              const input = document.createElement("input");
              input.type = type || "password";
              input.autocomplete = "off";
              input.spellcheck = false;
              input.dataset.pasteId = fid;
              input.placeholder = label;
              input.setAttribute("aria-label", label);
              wrap.append(cap, input);
              form.append(wrap);
              return input;
            });
            const hint = document.createElement("small");
            hint.textContent =
              "Stays in this tab\u2019s session storage; sent over HTTPS with your requests; never saved on the server. Close the tab to forget it.";
            const actions = document.createElement("div");
            const save = document.createElement("button");
            save.type = "submit";
            save.textContent = "Use in this tab";
            const cancel = document.createElement("button");
            cancel.type = "button";
            cancel.textContent = "Cancel";
            cancel.onclick = () => {
              form.hidden = true;
              open.hidden = false;
            };
            const err = document.createElement("small");
            actions.append(save, cancel);
            form.append(hint, actions, err);
            open.onclick = () => {
              form.hidden = false;
              open.hidden = true;
              open.setAttribute("aria-expanded", "true");
              inputs[0]?.focus();
            };
            form.onsubmit = (ev) => {
              ev.preventDefault();
              const next = pastedConnectorTokens();
              let any = false;
              for (const input of inputs) {
                const val = input.value.trim();
                if (val) any = true;
                if (val) next[input.dataset.pasteId] = val;
                else delete next[input.dataset.pasteId];
              }
              if (!any) {
                err.textContent = "Paste at least the main credential first.";
                return;
              }
              if (
                c.id === "supabase" &&
                (!next.supabaseUrl || !next.supabaseKey)
              ) {
                err.textContent =
                  "Supabase needs both the project URL and the service role key.";
                return;
              }
              savePastedConnectorTokens(next);
              if (accountUser) {
                const vaultFields = {};
                for (const input of inputs) {
                  const val = input.value.trim();
                  if (val) vaultFields[input.dataset.pasteId] = val;
                }
                apiFetch("/api/auth/tokens", {
                  method: "POST",
                  headers: { "X-Nexus": "1", "Content-Type": "application/json" },
                  body: JSON.stringify({ connector: c.id, fields: vaultFields }),
                }).catch(() => {});
              }
              load();
            };
            pasteRow.append(open, form);
          }
          if (accountUser && accountVault.includes(c.id)) {
            const vaultRow = document.createElement("div");
            vaultRow.className = "nexus-connector-paste";
            const vaultNote = document.createElement("small");
            vaultNote.textContent = "Token saved to your account (encrypted).";
            const vaultRemove = document.createElement("button");
            vaultRemove.type = "button";
            vaultRemove.className = "nexus-connector-paste-remove";
            vaultRemove.textContent = "Remove account token";
            vaultRemove.onclick = async () => {
              vaultRemove.disabled = true;
              await apiFetch("/api/auth/tokens", {
                method: "DELETE",
                headers: { "X-Nexus": "1", "Content-Type": "application/json" },
                body: JSON.stringify({ connector: c.id }),
              }).catch(() => {});
              load();
            };
            vaultRow.append(vaultNote, vaultRemove);
            pasteRow.after(vaultRow);
          }
          li.append(pasteRow);
        }
        list.append(li);
      });
      renderOnboarding(data);
      panel.querySelector(".nexus-connector-foot").innerHTML =
        "GitHub: tap Connect GitHub to link your own account (one click, on github.com). Other connectors: set env var(s) in Vercel \u2192 Project Settings \u2192 Environment Variables (Production) then redeploy \u2014 or paste your own token below (this tab only). A connector\u2019s tools appear in chat only after it\u2019s connected. Auto-approve skips its confirmation card (Neon SQL always asks). <a href=\"/privacy\" target=\"_blank\" rel=\"noopener\">Privacy policy</a> \u00b7 <a href=\"/terms\" target=\"_blank\" rel=\"noopener\">Terms</a>";
    };
    const load = async () => {
      panel.classList.add("is-loading");
      try {
        await refreshAccount().catch(() => {});
        render(await (await apiFetch("/api/connectors/status", { credentials: "same-origin" })).json());
      } catch {
        panel.querySelector(".nexus-connector-foot").textContent =
          "Connector status unavailable.";
      } finally {
        panel.classList.remove("is-loading");
      }
    };
    const show = (open) => {
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
      if (open) {
        load();
        panel.querySelector("header button")?.focus();
      } else button.focus();
    };
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !panel.hidden) show(false);
    });
    button.onclick = () => show(panel.hidden);
    const FIRST_COMMIT_PROMPT =
      "Create a small index.html file with a friendly hello message, then commit it to GitHub. If I have no suitable repo yet, create a new private repo called nexus-hello and commit there. Then show me the link to the file.";
    function fillComposer(text) {
      const ta =
        document.querySelector('textarea[aria-label="Message Nexus"]') ||
        document.querySelector("textarea");
      if (!ta) return false;
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      if (setter) setter.call(ta, text);
      else ta.value = text;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      ta.focus();
      return true;
    }
    function renderOnboarding(data) {
      const box = panel.querySelector(".nexus-onboarding");
      let dismissed = false;
      try {
        dismissed =
          localStorage.getItem("nexus-onboarding-dismissed") === "1";
      } catch {}
      if (dismissed || !data || !Array.isArray(data.connectors)) {
        box.hidden = true;
        return;
      }
      const gh = data.connectors.find((c) => c.id === "github");
      const ghConnected =
        !!gh && (gh.status === "connected" || gh.status === "unverified");
      box.replaceChildren();
      box.hidden = false;
      const head = document.createElement("div");
      head.className = "nexus-onboarding-head";
      const title = document.createElement("strong");
      title.textContent = "Get started";
      const dismiss = document.createElement("button");
      dismiss.type = "button";
      dismiss.textContent = "Dismiss";
      dismiss.onclick = () => {
        try {
          localStorage.setItem("nexus-onboarding-dismissed", "1");
        } catch {}
        box.hidden = true;
      };
      head.append(title, dismiss);
      box.append(head);
      const step = (n, label, done, text, actionLabel, onclick) => {
        const row = document.createElement("div");
        row.className = "nexus-onboarding-step" + (done ? " is-done" : "");
        const num = document.createElement("span");
        num.textContent = done ? "\u2713" : String(n);
        const body = document.createElement("span");
        const t = document.createElement("strong");
        t.textContent = label;
        const d = document.createElement("small");
        d.textContent = text;
        body.append(t, d);
        row.append(num, body);
        if (actionLabel && onclick) {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = actionLabel;
          b.onclick = onclick;
          row.append(b);
        }
        box.append(row);
      };
      step(1, "Sign in", true, "You\u2019re signed in on this device.");
      step(
        2,
        "Connect GitHub",
        ghConnected,
        ghConnected
          ? "Connected \u2014 Nexus can commit and read issues as you."
          : "Link your account so Nexus can commit for you.",
        ghConnected
          ? null
          : "Connect GitHub",
        ghConnected
          ? null
          : () =>
              panel.querySelector(".nexus-connector-connect")?.click(),
      );
      step(
        3,
        "Your first commit",
        false,
        "Prefills a starter prompt in the message box \u2014 review it, then press send.",
        "Prefill first-commit prompt",
        (ev) => {
          const b = ev.currentTarget;
          if (fillComposer(FIRST_COMMIT_PROMPT)) {
            show(false);
          } else {
            navigator.clipboard
              ?.writeText(FIRST_COMMIT_PROMPT)
              .then(() => {
                b.textContent = "Prompt copied \u2014 paste it below";
              })
              .catch(() => {
                b.textContent = FIRST_COMMIT_PROMPT;
              });
          }
        },
      );
    }
    function whatsNewSeen() {
      try {
        return localStorage.getItem("nexus-whatsnew-seen") || "";
      } catch {
        return "";
      }
    }
    function renderWhatsNew() {
      const box = panel.querySelector(".nexus-whatsnew");
      if (!box.children.length) {
        for (const entry of WHATS_NEW) {
          const wrap = document.createElement("div");
          const h = document.createElement("strong");
          h.textContent = entry.title + " \u00b7 " + entry.v;
          const ul = document.createElement("ul");
          for (const point of entry.points) {
            const li = document.createElement("li");
            li.textContent = point;
            ul.append(li);
          }
          wrap.append(h, ul);
          box.append(wrap);
        }
      }
      return box;
    }
    const whatsNewBox = renderWhatsNew();
    const updateBadge = () => {
      const badge = button.querySelector(".nexus-badge");
      if (badge) badge.hidden = whatsNewSeen() === WHATS_NEW[0].v;
    };
    updateBadge();
    const whatsNewToggle = panel.querySelector(".nexus-whatsnew-toggle");
    whatsNewToggle.setAttribute("aria-expanded", "false");
    whatsNewToggle.onclick = () => {
      whatsNewBox.hidden = !whatsNewBox.hidden;
      whatsNewToggle.setAttribute(
        "aria-expanded",
        String(!whatsNewBox.hidden),
      );
      if (!whatsNewBox.hidden) {
        try {
          localStorage.setItem("nexus-whatsnew-seen", WHATS_NEW[0].v);
        } catch {}
        updateBadge();
      }
    };
    panel.querySelector("header button").onclick = () => show(false);
    const oauthParams = new URLSearchParams(location.search);
    if (oauthParams.has("github")) {
      const connected = oauthParams.get("github") === "connected";
      oauthParams.delete("github");
      oauthParams.delete("reason");
      const qs = oauthParams.toString();
      history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
      load().then(() => {
        panel.querySelector(".nexus-connector-foot").textContent = connected
          ? "GitHub connected \u2014 Nexus will now act as your GitHub account in this browser. Tap Disconnect GitHub to remove it."
          : "GitHub connection didn\u2019t finish. Open this panel and tap Connect GitHub to try again.";
        show(true);
      });
    }
    if (oauthParams.has("signedin")) {
      const signedInOk = oauthParams.get("signedin") === "1";
      oauthParams.delete("signedin");
      const signinQs = oauthParams.toString();
      history.replaceState(null, "", location.pathname + (signinQs ? "?" + signinQs : "") + location.hash);
      load().then(() => {
        panel.querySelector(".nexus-connector-foot").textContent = signedInOk
          ? "Signed in with GitHub \u2014 tokens you paste can now save to your account vault, and your auto-approve choices sync server-side."
          : "GitHub sign-in didn\u2019t finish. Open this panel and tap Sign in with GitHub to try again.";
        show(true);
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") show(false);
    });
  });
})();

/* Tools bridge panel: n8n, Supabase and MCP normally fetch straight from
   the browser, which CORS often blocks. Opening those cards instead runs
   the request through POST /api/tools/bridge on the Nexus server.
   Credentials typed here are sent only for that one request (Supabase key
   travels in a header) and are never stored or logged. The bundle's own
   direct-from-browser runners stay reachable via Search → Launch tools.
   Status chips on the Tools cards say what each tool needs: nothing
   (runs in the browser, with the server key, or your own key/endpoint). */
(() => {
  const LOCAL_TOOLS = new Set([
    "Python", "Pandas", "Plotly", "Tesseract OCR", "PDF Toolkit",
    "SQL Playground", "Data Cleaner", "JSON Studio", "Regex Lab",
    "Image Studio", "QR & Barcode", "Dev Utilities", "Text Toolkit",
    "Math & Units", "Speech & Dictation", "Pipelines", "Diagnostics",
  ]);
  const ENDPOINT_TOOLS = {
    n8n: "Your webhook URL",
    Supabase: "Your project + anon key",
    MCP: "Your MCP server URL",
    "API Tester": "Any HTTPS endpoint",
  };
  const BRIDGE_TOOLS = { n8n: "n8n", Supabase: "supabase", MCP: "mcp" };
  let sessionKeys = null;
  const chipFor = (name) => {
    if (!name) return null;
    if (LOCAL_TOOLS.has(name))
      return { kind: "local", text: "Runs in browser" };
    if (ENDPOINT_TOOLS[name])
      return { kind: "endpoint", text: ENDPOINT_TOOLS[name] };
    if (sessionKeys === null) return null;
    if (name === "Whisper")
      return sessionKeys.includes("OpenAI")
        ? { kind: "ready", text: "Server key ready" }
        : { kind: "key", text: "Your OpenAI key" };
    if (name === "Unstructured")
      return sessionKeys.includes("Unstructured")
        ? { kind: "ready", text: "Server key ready" }
        : { kind: "key", text: "Your Unstructured key" };
    if (name === "Web Reader & Search")
      return ["Tavily", "Exa", "Firecrawl"].some((k) =>
        sessionKeys.includes(k),
      )
        ? { kind: "ready", text: "Server search ready" }
        : { kind: "key", text: "Connect a search provider" };
    return null;
  };
  const tagCards = () => {
    document.querySelectorAll(".tiles article").forEach((article) => {
      if (article.dataset.nexusChip) return;
      const name = article.querySelector("h2")?.textContent?.trim();
      const spec = chipFor(name);
      if (!spec) return;
      const chip = document.createElement("span");
      chip.className = "nexus-tool-chip is-" + spec.kind;
      chip.textContent = spec.text;
      const foot = article.querySelector(".tilefoot");
      if (foot) foot.before(chip);
      else article.append(chip);
      article.dataset.nexusChip = spec.text;
    });
  };
  addEventListener("DOMContentLoaded", () => {
    const panel = document.createElement("section");
    panel.id = "nexus-tools-bridge";
    panel.setAttribute("aria-label", "Tools bridge");
    panel.hidden = true;
    panel.innerHTML =
      '<header><strong>Tools bridge</strong><button aria-label="Close tools bridge">×</button></header><p class="nexus-tools-note"></p><div class="nexus-tools-form"></div><div class="nexus-tools-result" aria-live="polite"></div>';
    document.body.append(panel);
    const root = document.getElementById("nexus-root");
    if (root)
      new MutationObserver(() => tagCards()).observe(root, {
        childList: true,
        subtree: true,
      });
    apiFetch("/api/session", { headers: { "X-Nexus": "1" }, credentials: "same-origin" })
      .then((r) => r.json())
      .then((s) => {
        sessionKeys = Array.isArray(s.keys) ? s.keys : [];
      })
      .catch(() => {
        sessionKeys = [];
      })
      .finally(() => tagCards());
    let controller = null;
    const el = (tag, attrs = {}, text) => {
      const node = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "class") node.className = v;
        else node.setAttribute(k, v);
      }
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const field = (label, input) => {
      const wrap = el("label", { class: "nexus-tools-field" });
      wrap.append(document.createTextNode(label), input);
      return wrap;
    };
    const input = (attrs) => el("input", attrs);
    const pre = (text) => {
      const node = el("pre", { class: "nexus-tools-pre" }, text);
      return node;
    };
    const showResult = (node) => {
      const box = panel.querySelector(".nexus-tools-result");
      box.replaceChildren(...(Array.isArray(node) ? node : [node]));
    };
    const renderTable = (rows) => {
      const cols = [];
      for (const row of rows || [])
        for (const k of Object.keys(row || {}))
          if (!cols.includes(k) && cols.length < 8) cols.push(k);
      const table = el("table", { class: "nexus-tools-table" });
      const head = el("tr");
      cols.forEach((c) => head.append(el("th", {}, c)));
      const body = el("tbody");
      (rows || []).slice(0, 50).forEach((row) => {
        const tr = el("tr");
        cols.forEach((c) => {
          const v = row?.[c];
          tr.append(el("td", {}, v === null || v === undefined ? "" : String(v)));
        });
        body.append(tr);
      });
      table.append(el("thead", {}, ""), body);
      table.querySelector("thead").append(head);
      const wrap = el("div", { class: "nexus-tools-tablewrap" });
      wrap.append(table);
      return wrap;
    };
    const renderResult = (tool, data) => {
      const nodes = [];
      if (tool === "n8n") {
        nodes.push(
          el(
            "p",
            { class: "nexus-tools-status" + (data.ok ? "" : " is-error") },
            `HTTP ${data.status} · ${data.ms} ms` +
              (data.ok ? "" : " — the webhook did not accept the request"),
          ),
        );
        nodes.push(
          pre(
            typeof data.body === "string"
              ? data.body || "(empty response body)"
              : JSON.stringify(data.body, null, 2),
          ),
        );
      } else if (tool === "supabase") {
        if (!data.ok) {
          nodes.push(
            el(
              "p",
              { class: "nexus-tools-status is-error" },
              `Supabase returned HTTP ${data.status}: ${data.error || "request failed"}`,
            ),
          );
        } else {
          nodes.push(
            el(
              "p",
              { class: "nexus-tools-status" },
              `${data.rows.length} row${data.rows.length === 1 ? "" : "s"}` +
                (data.total !== null && data.total !== undefined
                  ? ` of ${data.total} · `
                  : " · ") +
                `${data.schema}.${data.table}, page ${data.page}`,
            ),
          );
          if (data.rows.length) nodes.push(renderTable(data.rows));
          else nodes.push(el("p", { class: "nexus-tools-empty" }, "No rows returned. Row-level security or your filters may be hiding rows."));
          nodes.push(pre(JSON.stringify(data.rows, null, 2)));
        }
      } else if (tool === "mcp") {
        const bits = [];
        if (data.server?.name)
          bits.push(
            `${data.server.name}${data.server.version ? " " + data.server.version : ""}`,
          );
        if (data.server?.protocolVersion)
          bits.push(`protocol ${data.server.protocolVersion}`);
        bits.push(
          `${data.tools.length} tools · ${data.resources.length} resources · ${data.prompts.length} prompts`,
        );
        nodes.push(el("p", { class: "nexus-tools-status" }, bits.join(" · ")));
        nodes.push(
          pre(
            JSON.stringify(
              {
                tools: data.tools,
                resources: data.resources,
                prompts: data.prompts,
              },
              null,
              2,
            ),
          ),
        );
      }
      showResult(nodes);
    };
    const runBridge = async (tool, values, button) => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      button.disabled = true;
      button.textContent = "Sending via Nexus server…";
      showResult(el("p", { class: "nexus-tools-status" }, "Sending…"));
      try {
        const r = await apiFetch("/api/tools/bridge", {
          method: "POST",
          credentials: "same-origin",
          headers: { "X-Nexus": "1", "Content-Type": "application/json" },
          body: JSON.stringify({ tool, ...values }),
          signal,
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw Error(data.error || `Bridge unavailable (HTTP ${r.status}).`);
        renderResult(tool, data);
      } catch (e) {
        if (e.name !== "AbortError")
          showResult(
            el(
              "p",
              { class: "nexus-tools-status is-error" },
              e.message || "The request failed.",
            ),
          );
      } finally {
        button.disabled = false;
        button.textContent = button.dataset.label;
      }
    };
    const openBridge = (name) => {
      const tool = BRIDGE_TOOLS[name];
      panel.hidden = false;
      panel.querySelector("header strong").textContent =
        name + " — via Nexus server";
      panel.querySelector(".nexus-tools-note").textContent =
        tool === "n8n"
          ? "Sends one request to your webhook through the Nexus server, so browser CORS never blocks it. This can trigger a real workflow. Header values are used only for this request."
          : tool === "supabase"
            ? "Reads rows through the Nexus server with your publishable or anon key. Never enter a service-role or secret key. The key is used only for this request."
            : "Discovers tools on your MCP server through the Nexus server (Streamable HTTP). Tokens are used only for this request.";
      const form = panel.querySelector(".nexus-tools-form");
      form.replaceChildren();
      showResult(el("p", { class: "nexus-tools-empty" }, "Nothing run yet."));
      const values = {};
      const collect = () => {
        form.querySelectorAll("[data-bind]").forEach((node) => {
          values[node.dataset.bind] = node.value;
        });
        return values;
      };
      const runButton = el(
        "button",
        { class: "nexus-tools-run primary", type: "button" },
        tool === "n8n"
          ? "Send to n8n via server"
          : tool === "supabase"
            ? "Query Supabase via server"
            : "Discover MCP tools via server",
      );
      runButton.dataset.label = runButton.textContent;
      runButton.onclick = () => runBridge(tool, collect(), runButton);
      if (tool === "n8n") {
        form.append(
          field(
            "HTTPS endpoint",
            input({
              "data-bind": "endpoint",
              type: "url",
              placeholder: "https://your-n8n.example.com/webhook/…",
              autocomplete: "off",
            }),
          ),
        );
        const row = el("div", { class: "nexus-tools-row" });
        const methodSel = el("select", { "data-bind": "method" });
        ["POST", "GET"].forEach((m) =>
          methodSel.append(el("option", { value: m }, m)),
        );
        row.append(
          field("Method", methodSel),
          field(
            "Header name (optional)",
            input({
              "data-bind": "headerName",
              type: "text",
              placeholder: "X-Hook-Auth",
              autocomplete: "off",
            }),
          ),
        );
        form.append(row);
        form.append(
          field(
            "Header value (optional)",
            input({
              "data-bind": "headerValue",
              type: "password",
              autocomplete: "off",
            }),
          ),
        );
        const area = el(
          "textarea",
          {
            "data-bind": "payload",
            rows: "5",
            spellcheck: "false",
          },
          '{"message":"Hello from Nexus"}',
        );
        form.append(field("JSON payload", area));
      } else if (tool === "supabase") {
        form.append(
          field(
            "Project URL",
            input({
              "data-bind": "projectUrl",
              type: "url",
              placeholder: "https://<project-ref>.supabase.co",
              autocomplete: "off",
            }),
          ),
        );
        form.append(
          field(
            "Publishable or anon key",
            input({
              "data-bind": "apiKey",
              type: "password",
              autocomplete: "off",
            }),
          ),
        );
        const row1 = el("div", { class: "nexus-tools-row" });
        row1.append(
          field(
            "Schema",
            input({ "data-bind": "schema", type: "text", value: "public" }),
          ),
          field(
            "Table",
            input({
              "data-bind": "table",
              type: "text",
              placeholder: "users",
              autocomplete: "off",
            }),
          ),
        );
        form.append(row1);
        form.append(
          field(
            "Columns",
            input({ "data-bind": "columns", type: "text", value: "*" }),
          ),
        );
        const row2 = el("div", { class: "nexus-tools-row" });
        row2.append(
          field(
            "Filter column",
            input({ "data-bind": "filterColumn", type: "text" }),
          ),
          field("Filter value", input({ "data-bind": "filterValue", type: "text" })),
        );
        form.append(row2);
        const row3 = el("div", { class: "nexus-tools-row" });
        const opSel = el("select", { "data-bind": "filterOperator" });
        ["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike"].forEach(
          (op) => opSel.append(el("option", { value: op }, op)),
        );
        const dirSel = el("select", { "data-bind": "orderDirection" });
        [["asc", "Ascending"], ["desc", "Descending"]].forEach(([v, t]) =>
          dirSel.append(el("option", { value: v }, t)),
        );
        row3.append(field("Operator", opSel), field("Direction", dirSel));
        form.append(row3);
        const row4 = el("div", { class: "nexus-tools-row" });
        row4.append(
          field(
            "Order by",
            input({ "data-bind": "orderBy", type: "text" }),
          ),
          field(
            "Page",
            input({ "data-bind": "page", type: "number", value: "1", min: "1" }),
          ),
        );
        form.append(row4);
        const sizeSel = el("select", { "data-bind": "pageSize" });
        [10, 25, 50, 100].forEach((n) => {
          const opt = el("option", { value: String(n) }, String(n));
          if (n === 50) opt.selected = true;
          sizeSel.append(opt);
        });
        form.append(field("Page size", sizeSel));
      } else {
        form.append(
          field(
            "HTTPS endpoint",
            input({
              "data-bind": "endpoint",
              type: "url",
              placeholder: "https://your-mcp-server.example.com/mcp",
              autocomplete: "off",
            }),
          ),
        );
        form.append(
          field(
            "Bearer token (optional)",
            input({
              "data-bind": "bearerToken",
              type: "password",
              autocomplete: "off",
            }),
          ),
        );
        const row = el("div", { class: "nexus-tools-row" });
        const timeoutSel = el("select", { "data-bind": "timeoutSec" });
        [10, 30, 60].forEach((n) => {
          const opt = el("option", { value: String(n) }, n + "s");
          if (n === 30) opt.selected = true;
          timeoutSel.append(opt);
        });
        row.append(
          field(
            "Header name (optional)",
            input({
              "data-bind": "headerName",
              type: "text",
              placeholder: "X-Api-Key",
              autocomplete: "off",
            }),
          ),
          field("Timeout", timeoutSel),
        );
        form.append(row);
        form.append(
          field(
            "Header value (optional)",
            input({
              "data-bind": "headerValue",
              type: "password",
              autocomplete: "off",
            }),
          ),
        );
      }
      form.append(runButton);
      form.querySelector("input, textarea")?.focus();
    };
    const close = () => {
      controller?.abort();
      panel.hidden = true;
    };
    panel.querySelector("header button").onclick = close;
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });
    document.addEventListener(
      "click",
      (e) => {
        const btn = e.target.closest?.(".tiles article h2 button");
        if (!btn) return;
        const name = btn.textContent.trim();
        if (!BRIDGE_TOOLS[name]) {
          close();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        openBridge(name);
      },
      true,
    );
    tagCards();
  });
})();
