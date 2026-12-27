// Shared artifact helpers for the canvas panel (public/liquid-glass.html),
// the standalone share viewer (public/artifact.html) and tests.
// Pure functions only: no DOM access, so it runs in Node and browsers.

const CODE_EXT =
  /^(js|mjs|cjs|ts|tsx|jsx|css|scss|json|py|sh|bash|yml|yaml|toml|sql|go|rs|java|rb|c|h|cpp|cs|php|kt|swift|lua|xml|ini|env)$/;
const IMAGE_EXT = /^(png|jpe?g|gif|webp|avif|bmp|ico)$/;

export function ext(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ""));
  return m ? m[1].toLowerCase() : "";
}

export function kindOf(artifact) {
  const a = artifact || {};
  const x = ext(a.name);
  const kind = String(a.kind || "").toLowerCase();
  const mime = String(a.mime || "").toLowerCase();
  if (kind === "html" || kind === "svg" || kind === "markdown" || kind === "code") return kind;
  if (mime.includes("html") || x === "html" || x === "htm") return "html";
  if (mime.includes("svg") || x === "svg") return "svg";
  if (mime.includes("markdown") || x === "md" || x === "markdown") return "markdown";
  if (mime.startsWith("image/") || IMAGE_EXT.test(x)) return "image";
  if (kind === "image") return "image";
  if (CODE_EXT.test(x)) return "code";
  return "text";
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ESC[c]);

export function inlineMd(s) {
  return escHtml(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>")
    .replace(
      /\[([^\]]+)\]\((https?:[^)\s]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    );
}

// Small, dependency-free markdown renderer: headings, lists, fenced code,
// tables, quotes, rules, inline code/bold/italic/links. Everything is
// escaped before formatting, so artifact markdown cannot inject markup.
export function markdown(src) {
  const lines = String(src == null ? "" : src).replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  const list = (tag, items) => {
    if (!items.length) return;
    out.push(`<${tag}>${items.map((t) => `<li>${inlineMd(t)}</li>`).join("")}</${tag}>`);
  };
  const bullet = /^\s*([-*+]|\d+[.)])\s+/;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const buf = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i += 1;
      out.push(`<pre><code>${escHtml(buf.join("\n"))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      out.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`);
      i += 1;
      continue;
    }
    if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items = [];
      while (i < lines.length && bullet.test(lines[i]))
        items.push(lines[i++].replace(bullet, ""));
      list(ordered ? "ol" : "ul", items);
      continue;
    }
    if (
      /^\s*\|.*\|\s*$/.test(line) &&
      i + 1 < lines.length &&
      /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])
    ) {
      const head = line.split("|").slice(1, -1).map((c) => c.trim());
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]))
        rows.push(lines[i++].split("|").slice(1, -1).map((c) => c.trim()));
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${inlineMd(c)}</th>`).join("")}</tr></thead>` +
          `<tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`,
      );
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i]))
        quote.push(lines[i++].replace(/^>\s?/, ""));
      out.push(`<blockquote>${inlineMd(quote.join(" "))}</blockquote>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push("<hr>");
      i += 1;
      continue;
    }
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|```|>|\s*([-*+]|\d+[.)])\s)/.test(lines[i])
    )
      para.push(lines[i++]);
    out.push(`<p>${inlineMd(para.join(" "))}</p>`);
  }
  return `<div class="doc">${out.join("\n")}</div>`;
}

/* ---------- share-link payloads ----------
   A share link carries the artifact itself, deflate-compressed, in the URL
   fragment (#a=z…). Fragments are never sent to a server, so sharing needs
   no storage and links keep working: no database, no expiry, no account. */

const b64url = (bytes) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const unb64url = (s) => {
  const norm = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(norm + "===".slice((norm.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};

async function deflate(text) {
  if (typeof CompressionStream !== "function") return null;
  try {
    const body = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(body).arrayBuffer());
  } catch {
    return null;
  }
}

async function inflate(bytes) {
  if (typeof DecompressionStream !== "function") return null;
  try {
    const body = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new TextDecoder().decode(await new Response(body).arrayBuffer());
  } catch {
    return null;
  }
}

export async function encodePayload(payload) {
  const json = JSON.stringify(payload);
  const packed = await deflate(json);
  return packed ? `a=z${b64url(packed)}` : `a=r${b64url(new TextEncoder().encode(json))}`;
}

export async function decodePayload(hash) {
  const raw = String(hash || "").replace(/^#/, "");
  const m = /^(?:a=)?([zr])([A-Za-z0-9_-]+)$/.exec(raw);
  if (!m) return null;
  try {
    const bytes = unb64url(m[2]);
    const text = m[1] === "z" ? await inflate(bytes) : new TextDecoder().decode(bytes);
    if (text == null) return null;
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || typeof parsed.source !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

const TEXT_EXT = /^(html?|xhtml|svg|md|markdown|js|mjs|cjs|jsx|ts|tsx|css|json|py|sh|bash|yml|yaml|sql|go|rs|java|kt|rb|c|h|cpp|cs|php|xml|txt|csv|tsv|log|env|ini|toml|conf)$/i;

/* Files travel as base64 so binaries survive. Text artifacts must be decoded
   before display, or the viewer shows a wall of base64 instead of the file. */
export function displaySource(name, source, extra) {
  const str = String(source == null ? "" : source);
  if (/^data:/i.test(str)) return str;
  const mime = String((extra && extra.mime) || "").toLowerCase();
  const textual =
    TEXT_EXT.test(String(name || "").split(".").pop().toLowerCase()) ||
    /^text\//.test(mime) ||
    /json|javascript|ecmascript|xml|svg|x-sh|x-yaml|csv/.test(mime);
  if (!textual) return str;
  const v = str.replace(/\s+/g, "");
  if (v.length < 32 || v.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return str;
  try {
    const bin = atob(v);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text) return str;
    const ctrl = (text.match(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g) || []).length;
    return ctrl / Math.max(1, text.length) > 0.005 ? str : text;
  } catch {
    return str;
  }
}

export function payloadFor(name, source, extra) {
  const kind = kindOf({ name, ...(extra || {}) });
  return {
    v: 1,
    name: String(name || "artifact.txt").slice(0, 160),
    kind,
    source: String(source == null ? "" : source),
    ...(extra?.mime ? { mime: String(extra.mime) } : {}),
    made: new Date().toISOString().slice(0, 10),
  };
}
