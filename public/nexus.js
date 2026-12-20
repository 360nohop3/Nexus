const nexusRuns = new Map();
window.nexusAbort = (id) => nexusRuns.get(id)?.abort();
window.nexusChat = async (id, update, body) => {
  const controller = new AbortController();
  nexusRuns.set(id, controller);
  const images = pendingImages;
  pendingImages = [];
  try {
    const r = await fetch("/api/guest/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...withImages(body, images), stream: true }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(240000)]),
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
    let text = "",
      buf = "";
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw Error("Chat interrupted. Please retry.");
      buf += value;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        const e = JSON.parse(line);
        if (e.error) throw Error(e.error);
        if (e.done) return { ...e, text };
        if (e.job) window.nexusPoll(e.job);
        if (e.artifact) window.nexusOutput(e.artifact);
        if (e.delta) text += e.delta;
        update(id, {
          text: e.step
            ? text + "\n\n" + e.step.replaceAll("_", " ") + "…"
            : text,
        });
      }
    }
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
      { type: "text", text: last.content.trim() || "Describe the attached image." },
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
    let scale = Math.min(1, IMAGE_LIMITS.side / Math.max(bitmap.width, bitmap.height));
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
  try {
    const pictures = files.filter((f) => f.image);
    if (pictures.length > IMAGE_LIMITS.count)
      throw Error("Attach at most " + IMAGE_LIMITS.count + " images per message.");
    const urls = new Map();
    let total = 0;
    for (const f of pictures) {
      const blob = await get(f.id);
      if (!blob) throw Error("Please reattach " + f.name);
      const url = await compressImage(blob, f.name);
      total += url.length;
      if (total > IMAGE_LIMITS.total)
        throw Error("Images are too large together. Attach fewer or smaller images.");
      urls.set(f.id, url);
    }
    const localModule = await import("/zip-browser.mjs");
    const needsLocal = (f) => !f.image && (f.size > 5000000 || /\.(txt|md|csv|json|html?|js|jsx|ts|tsx|py|sql|java|css|log|cpp|rs|go|xml|ya?ml|pdf|docx|zip)$/i.test(f.name));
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
            text: 'Image "' + f.name + '" is attached to the user\'s message.',
            image: false,
          };
        if (needsLocal(f)) {
          const blob = await get(f.id);
          if (!blob) throw Error("Please reattach " + f.name);
          const local = await localModule.processLocalFile(blob, query);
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
            "X-Name": encodeURIComponent(f.name),
            "X-Question": encodeURIComponent(query.slice(0, 500)),
          },
          signal: AbortSignal.timeout(120000),
        });
        if (r.status === 413)
          throw Error("Server upload exceeds 5 MB. Text and ZIP files up to 50 MB are handled locally; other file types need a public direct URL or a smaller upload.");
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        return { ...f, text: data.text, image: false };
      }),
    );
    pendingImages = pictures.map((f) => urls.get(f.id));
    return out;
  } catch (e) {
    pendingImages = [];
    throw e;
  }
};
window.nexusOutput = ({ name, data, url, blob, kind, status, mime }) => {
  const tray =
    document.getElementById("nexus-results") ||
    document.body.appendChild(document.createElement("section"));
  tray.id = "nexus-results";
  tray.setAttribute("aria-label", "Generated files");
  const item = tray.appendChild(document.createElement("div"));
  const close = item.appendChild(document.createElement("button"));
  close.textContent = "×";
  close.title = "Dismiss";
  close.onclick = () => {
    item.remove();
    if (data || blob) URL.revokeObjectURL(url);
  };
  if (blob) url = URL.createObjectURL(blob);
  else if (data)
    url = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
        type:
          mime || (kind === "audio"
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
  if (kind || name.endsWith(".png")) {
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
        { signal: AbortSignal.timeout(30000) },
      );
      if (r.status >= 500) continue;
      const data = await r.json();
      if (data.error) throw Error(data.error);
      if (data.url || data.urls?.length) {
        msg.parentElement.remove();
        const urls = data.urls || [data.url];
        urls.forEach((mediaUrl, index) => window.nexusOutput({
          kind,
          name: kind === "image" ? `Generated image ${index + 1}.png` : "Generated video",
          url: mediaUrl,
        }));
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
