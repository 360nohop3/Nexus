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
  if (!source?.editing && /\b(zip|archive)\b/i.test(question)) {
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
async function loadCapabilities(model = "") {
  const revision = ++modeRevision;
  try {
    const response = await fetch(
      "/api/session?model=" + encodeURIComponent(model),
      { headers: { "X-Nexus": "1" } },
    );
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
  } catch {
    details.textContent = "Capabilities unavailable.";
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
  const expandLiveTimelines = () => {
    for (const timeline of document.querySelectorAll(".answer .timeline")) {
      const answer = timeline.closest(".answer");
      const disclosure = timeline.parentElement;
      const live = answer?.querySelector(".animate-spin");
      if (live && disclosure?.tagName === "DETAILS") disclosure.open = true;
      for (const summary of timeline.querySelectorAll("details > summary")) {
        if (summary.dataset.nexusProgress) continue;
        summary.dataset.nexusProgress = "1";
        const label = summary.textContent || "";
        const icon = /Ran commands|Python/.test(label)
          ? "›_"
          : /Searched/.test(label)
            ? "⌕"
            : /Explored|Reading a/.test(label)
              ? "◎"
              : /ZIP|Creating a|Preparing a|Editing a|Worked on files/.test(label)
                ? "▣"
                : /Generating|Creating speech/.test(label)
                  ? "✦"
                  : "●";
        const glyph = document.createElement("span");
        glyph.className = "nexus-step-icon";
        glyph.setAttribute("aria-hidden", "true");
        glyph.textContent = icon;
        summary.prepend(glyph);
        if (/\d+\s*ms\s*$/.test(label.trim())) {
          const done = document.createElement("span");
          done.className = "nexus-step-done";
          done.setAttribute("aria-hidden", "true");
          done.textContent = "✓";
          summary.prepend(done);
        }
      }
    }
  };
  new MutationObserver(expandLiveTimelines).observe(root, {
    childList: true,
    subtree: true,
  });
  expandLiveTimelines();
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
          "nexus-enter 0.8s cubic-bezier(0.22, 0.61, 0.36, 1) both";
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
  loadCapabilities();
});
window.nexusAbort = (id) => nexusRuns.get(id)?.abort();
async function applyZipEdits(text, state, source) {
  if (!source?.editing) return text;
  try {
    const {validatedEdit} = await import('/archive-turn.mjs');
    const result = await validatedEdit(source,state,text);
    const name = source.file.name.replace(/\.zip$/i, "") + "-edited.zip";
    window.nexusOutput({ name, blob: result.blob, mime: "application/zip" });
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
  const text=await prepare({localOnly:true,messages:[{content:prompt}]},state,archives.get(localFiles),hadZip);
  return {text:'Local ZIP inspection only (no AI model connected).\n'+text,tool:'Local ZIP'};
};
window.nexusChat = async (id, update, body) => {
  const controller = new AbortController();
  nexusRuns.set(id, controller);
  const {localChat:chat,localFiles,hadZip}=body;
  delete body.localChat; delete body.localFiles; delete body.hadZip;
  const state=contexts.get(chat)||{chat,outputs:new Map()};
  const attached=archives.get(localFiles);
  const images = pendingImages;
  pendingImages = [];
  let timeline;
  try {
    const { ActivityTimeline, activityLabel, kindForTool } = await import("./chat-progress.mjs");
    timeline = new ActivityTimeline((steps) => update(id, { steps }));
    timeline.start("Preparing your request", "Checking chat context and attachments.");
    const source = await prepare(body, state, attached,hadZip);
    void loadCapabilities(body.model);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(240000)]);
    for(let pass=0;pass<2;pass++) {
    timeline.start("Waiting for AI response", "Request sent to the selected model.");
    const serialized = JSON.stringify({ ...withImages(body, images), stream: true });
    if(new TextEncoder().encode(serialized).length>4194304) throw Error('Chat exceeds 4 MiB. Remove images or narrow the ZIP; the manifest was not truncated.');
    const r = await fetch("/api/guest/chat", {
      method: "POST",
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
    const { consumeNdjson } = await import("./chat-stream.mjs");
    const result = await consumeNdjson(r.body, (e) => {
      if (e.step || e.artifact || e.job) usedTool = true;
      if (e.progress?.phase === "started")
        timeline.start(
          activityLabel(e.progress.tool),
          typeof e.progress.detail === "string" && e.progress.detail
            ? e.progress.detail.slice(0, 200)
            : "Running this action…",
          undefined,
          kindForTool(e.progress.tool),
        );
      else if (e.progress?.phase === "completed") timeline.finish("Complete");
      else if (e.progress?.phase === "failed")
        timeline.finish("Action did not complete; see the reply for details.");
      if (e.error) throw Error(text && !source?.editing ? text + "\n" + e.error : e.error);
      if (e.done) {
        timeline.finish("Response ready");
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
            window.nexusOutput({status:`${oldest} is no longer retained for edits. Re-attach the download.`});
          }
          remember(state);
        }
        window.nexusOutput({
          ...e.artifact, name,
          onRemove: () => {
            if (state.outputs.get(name) === data) state.outputs.delete(name);
          },
        });
      }
      if (e.delta && !(source && e.delta.trim() === "Tools run in compatibility mode for this model.")) {
        text += e.delta;
        if (!responseStarted && !e.notice) {
          responseStarted = true;
          timeline.start("Writing the response", "The model is composing its reply.");
        }
      }
      if (!source?.editing) update(id, { text });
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
    timeline.finish("Response ready");
    if (finalText !== text) update(id, { text: finalText });
    remember(state);
    return { ...result, text: finalText };
    }
  } catch (error) {
    timeline?.finish(error.name === "AbortError" ? "Cancelled" : "Stopped early");
    throw error;
  } finally {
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
      (f.size > 5000000 ||
        TEXT_EXTENSIONS.includes(f.name.toLowerCase().split(".").pop()) ||
        /\.(pdf|docx|zip)$/i.test(f.name));
    const needs = (f) => !f.image && (!f.text || f.text.length > 12000);
    if (
      files.some((f) => needs(f) && !needsLocal(f)) &&
      !confirm(
        "Process these attachments on the server? Files up to 5 MB are read there and may be sent to OpenAI and temporary vector storage if configured. Text and ZIP files up to 50 MB are processed locally in your browser.",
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
          return { ...f, text: local.text, image: false };
        }
        if (!needs(f)) return f;
        const blob = await get(f.id);
        if (!blob) throw Error("Please reattach " + f.name);
        const r = await fetch("/api/guest/upload", {
          method: "POST",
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
            "Server upload exceeds 5 MB. Text and ZIP files up to 50 MB are handled locally; other file types need a public direct URL or a smaller upload.",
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
window.nexusOutput = ({
  name,
  data,
  url,
  blob,
  kind,
  status,
  mime,
  onRemove,
}) => {
  const item = document.createElement("div");
  panel.querySelector("details").before(item);
  refreshFiles();
  showPanel(true);
  item.scrollIntoView({ block: "nearest" });
  const close = item.appendChild(document.createElement("button"));
  close.textContent = "×";
  close.title = "Dismiss";
  close.onclick = () => {
    item.remove();
    onRemove?.();
    refreshFiles();
    if (data || blob) URL.revokeObjectURL(url);
  };
  if (blob) url = URL.createObjectURL(blob);
  else if (typeof data === "string")
    url = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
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
      }),
    );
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
};
window.nexusPoll = async ({ kind, id }) => {
  const msg = window.nexusOutput({ status: "Queued " + kind + "…" });
  try {
    for (let i = 0; i < 150; i++) {
      await new Promise((r) => setTimeout(r, Math.min(5000, 1500 + i * 300)));
      if (!msg.isConnected) return;
      const r = await fetch(
        "/api/guest/media?" + new URLSearchParams({ id, kind }),
        { headers: { "X-Nexus": "1" }, signal: AbortSignal.timeout(30000) },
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

/* Connectors panel: GitHub/Vercel connection status. Tokens are
   server-side env configuration; this panel only ever displays boolean
   status plus the connected account/repo names. */
(() => {
  addEventListener("DOMContentLoaded", () => {
    const panel = document.createElement("section");
    panel.id = "nexus-connectors";
    panel.setAttribute("aria-label", "Connectors");
    panel.hidden = true;
    panel.innerHTML =
      '<header><strong>Connectors</strong><button aria-label="Close connectors">×</button></header><dl></dl><p>Loading…</p>';
    const button = document.createElement("button");
    button.id = "nexus-connectors-toggle";
    button.setAttribute("aria-controls", panel.id);
    button.setAttribute("aria-expanded", "false");
    button.innerHTML =
      '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M5 8h14v3a7 7 0 0 1-14 0Z"/><path d="M12 18v4"/></svg><span>Connect</span>';
    document.body.append(panel, button);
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
    const render = (data) => {
      const dl = panel.querySelector("dl");
      dl.replaceChildren();
      const row = (label, value) => {
        const r = document.createElement("div");
        const t = document.createElement("dt");
        const v = document.createElement("dd");
        t.textContent = label;
        v.textContent = value;
        r.append(t, v);
        dl.append(r);
      };
      const gh = data.github || {},
        vc = data.vercel || {};
      row(
        "GitHub",
        gh.configured
          ? "Connected" + (gh.login ? " as @" + gh.login : "")
          : "Not connected",
      );
      row("Default repo", gh.defaultRepo || "—");
      row(
        "Vercel",
        vc.configured
          ? "Connected (" + (vc.team || "personal account") + ")"
          : "Not connected",
      );
      panel.querySelector("p").textContent =
        "To connect, add GITHUB_TOKEN and/or VERCEL_TOKEN in Vercel → Project Settings → Environment Variables (Production), then redeploy. Tokens stay on the server. Once connected, just ask Nexus to commit to GitHub or deploy to Vercel.";
    };
    const load = async () => {
      try {
        render(await (await fetch("/api/connectors/status")).json());
      } catch {
        panel.querySelector("p").textContent =
          "Connector status unavailable.";
      }
    };
    const show = (open) => {
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
      if (open) load();
    };
    button.onclick = () => show(panel.hidden);
    panel.querySelector("header button").onclick = () => show(false);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") show(false);
    });
  });
})();
