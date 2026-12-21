const TOOL_LABELS = Object.freeze({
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
});

// Adjacent steps of one kind collapse into a single counted row, the way
// long tool runs are summarised as e.g. "Ran commands 3" instead of a
// long list of near-identical entries. The individual steps stay
// available, joined, in the grouped row's detail text.
const TOOL_KINDS = Object.freeze({
  run_code: "command",
  web_search: "search",
  fetch_url: "read",
  fetch_file: "read",
  create_file: "file",
  edit_file: "file",
  create_zip: "file",
  create_document: "file",
  generate_image: "media",
  generate_video: "media",
  text_to_speech: "media",
});

const GROUP_LABELS = Object.freeze({
  command: "Ran commands",
  search: "Searched the web",
  read: "Explored reads",
  file: "Worked on files",
  media: "Created media",
});

export function activityLabel(tool) {
  return TOOL_LABELS[tool] || "Working on your request";
}

export function kindForTool(tool) {
  return TOOL_KINDS[tool];
}

export function groupLabel(kind, count) {
  const base = GROUP_LABELS[kind];
  return base ? `${base} ${count}` : null;
}

function groupedSnapshot(steps) {
  const out = [];
  for (const step of steps) {
    const copy = { ...step };
    const last = out.at(-1);
    if (step.kind && last?.kind === step.kind && last.grouped) {
      last.items.push(copy);
      continue;
    }
    if (step.kind) {
      out.push({ ...copy, grouped: true, items: [copy] });
      continue;
    }
    out.push(copy);
  }
  return out.map((entry) => {
    if (!entry.grouped) return entry;
    const { grouped, items, duration: _own, ...first } = entry;
    if (items.length === 1)
      return items[0].duration != null
        ? { ...first, duration: items[0].duration }
        : first;
    const done = items.every((item) => item.duration != null);
    return {
      ...first,
      name: groupLabel(entry.kind, items.length) || first.name,
      detail: items
        .map(
          (item) =>
            `${item.name} — ${item.task || item.detail}` +
            (item.duration != null ? ` (${item.duration} ms)` : ""),
        )
        .join("\n"),
      ...(done
        ? { duration: items.reduce((sum, item) => sum + item.duration, 0) }
        : {}),
      count: items.length,
    };
  });
}

export class ActivityTimeline {
  constructor(onChange = () => {}, clock = Date.now) {
    this.onChange = onChange;
    this.clock = clock;
    this.steps = [];
    this.active = null;
  }

  start(name, detail = "In progress…", time = this.clock(), kind) {
    if (this.active) this.finish("Complete", time);
    this.active = {
      name,
      time,
      detail,
      ...(kind ? { kind, task: detail } : {}),
    };
    this.steps.push(this.active);
    this.publish();
  }

  finish(detail = "Complete", time = this.clock()) {
    if (!this.active) return;
    this.active.duration = Math.max(0, time - this.active.time);
    this.active.detail = detail;
    this.active = null;
    this.publish();
  }

  snapshot() {
    return groupedSnapshot(this.steps);
  }

  publish() {
    this.onChange(this.snapshot());
  }
}
