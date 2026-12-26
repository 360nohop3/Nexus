// Live status feed for a chat turn, Claude-style: one opening sentence,
// then a working area per real step. When a step finishes, a short update
// ("what was done / found") is staged and posted just before the next
// working area ("what's next"), so the feed reads in order. Nothing here
// invents progress: items only appear when the client actually starts or
// finishes prep, a model wait, a tool call, or the reply itself.

export const TOOL_LABELS = Object.freeze({
  web_search: "Searching the web",
  fetch_url: "Reading a public webpage",
  fetch_file: "Reading a file",
  create_file: "Creating a downloadable file",
  edit_file: "Editing a file",
  create_zip: "Building a ZIP archive",
  create_document: "Preparing a document",
  run_code: "Running Python code",
  generate_image: "Generating an image",
  generate_video: "Generating a video",
  text_to_speech: "Creating speech audio",
  commit_to_github: "Committing to GitHub",
  commit_zip_to_github: "Committing ZIP contents to GitHub",
  create_github_repo: "Creating a GitHub repo",
  deploy_to_vercel: "Deploying to Vercel",
});

export function statusLabel(tool) {
  return TOOL_LABELS[tool] || "Working on your request";
}

// One short sentence posted the moment a task is sent, derived only from
// what the client already knows (prompt wording and attachments) — it
// names the first real actions, never promises results.
export function openingLine({ prompt = "", hasZip = false, attachments = 0 } = {}) {
  if (hasZip)
    return "I'll read the attached ZIP first, then work on your request.";
  if (attachments > 0)
    return "I'll check your attachments first, then work on your request.";
  const q = String(prompt).toLowerCase();
  if (
    /\b(?:commit|push|upload|save)\b.{0,60}\bgithub\b|\bgithub\b.{0,60}\b(?:commit|push|upload)\b/.test(
      q,
    )
  )
    return "I'll commit the files to GitHub and confirm here when it's done.";
  if (/\bdeploy\b.{0,60}\bvercel\b|\bvercel\b.{0,60}\bdeploy/.test(q))
    return "I'll deploy it to Vercel and post the live link when it's ready.";
  if (/\bzip\b|\barchive\b/.test(q))
    return "I'll build the ZIP and confirm here when it's ready in Files.";
  if (/\b(?:search|news|latest|today|current|weather|price)\b/.test(q))
    return "I'll search for that first, then answer.";
  if (/\b(?:build|create|make|write|generate|design)\b/.test(q))
    return "I'll build that for you step by step and post updates here.";
  if (/\b(?:run|execute|python|script)\b/.test(q))
    return "I'll work through the code and show each step as it runs.";
  return "I'll work on your request step by step and post updates here as each step finishes.";
}

export function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
}

const clip = (value, max) => {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
};

const sentence = (text) =>
  /[.!?]$/.test(text) ? text : `${text}.`;

const decap = (text) =>
  text ? text.charAt(0).toLowerCase() + text.slice(1) : text;

export class StatusFeed {
  constructor(onChange = () => {}, clock = Date.now) {
    this.onChange = onChange;
    this.clock = clock;
    this.items = [];
    this.active = null;
    this.pendingUpdate = null;
  }

  open(text, at = this.clock()) {
    const line = clip(text, 200);
    if (!line) return;
    this.items.push({ type: "opening", text: line, at });
    this.publish();
  }

  start(label, detail = "", at = this.clock()) {
    if (this.active) this.closeActive("", "done", at);
    if (this.pendingUpdate) {
      this.items.push({
        type: "update",
        text: `${sentence(this.pendingUpdate)} Next: ${sentence(clip(label, 120))}`,
        at,
      });
      this.pendingUpdate = null;
    }
    const item = {
      type: "work",
      label: clip(label, 120),
      detail: clip(detail, 200),
      state: "active",
      startedAt: at,
      endedAt: null,
      outcome: "",
    };
    this.items.push(item);
    this.active = item;
    this.publish();
  }

  closeActive(outcome, state, at) {
    const item = this.active;
    if (!item) return null;
    item.state = state;
    item.endedAt = at;
    item.outcome = outcome ? clip(outcome, 220) : item.outcome;
    this.active = null;
    this.pendingUpdate = item.outcome || `${item.label} finished`;
    return item;
  }

  finish(outcome = "", state = "done", at = this.clock()) {
    if (!this.active) return;
    this.closeActive(outcome, state, at);
    this.publish();
  }

  // Terminal line for a failed or user-stopped turn. The active area (if
  // any) closes in the matching state so the feed never looks finished.
  endRun(state = "failed", reason = "", at = this.clock()) {
    const activeLabel = this.active?.label || "";
    if (this.active) this.closeActive("", state, at);
    this.pendingUpdate = null;
    const where = activeLabel ? ` while ${decap(activeLabel)}` : "";
    const text =
      state === "stopped"
        ? `You pressed Stop${where}. Anything already finished or delivered stays exactly as shown above.`
        : `This stopped here${where}: ${sentence(clip(reason, 200) || "Something went wrong.")} Nothing after this point ran — finished steps above are marked done.`;
    this.items.push({ type: "terminal", state, text: clip(text, 320), at });
    this.publish();
  }

  snapshot(now = this.clock()) {
    return this.items.map((item) => {
      if (item.type !== "work") return { ...item };
      const end = item.endedAt ?? now;
      return {
        ...item,
        durationMs: Math.max(0, end - item.startedAt),
      };
    });
  }

  publish() {
    this.onChange(this.snapshot());
  }
}
