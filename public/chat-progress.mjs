const TOOL_LABELS = Object.freeze({
  web_search: "Searching the web",
  fetch_url: "Reading a public webpage",
  create_file: "Creating a downloadable file",
  edit_file: "Editing a file",
  create_zip: "Building a ZIP archive",
  create_document: "Preparing a document",
  run_code: "Running Python code",
  generate_image: "Generating an image",
  generate_video: "Generating a video",
  text_to_speech: "Creating speech audio",
});

export function activityLabel(tool) {
  return TOOL_LABELS[tool] || "Working on your request";
}

export class ActivityTimeline {
  constructor(onChange = () => {}, clock = Date.now) {
    this.onChange = onChange;
    this.clock = clock;
    this.steps = [];
    this.active = null;
  }

  start(name, detail = "In progress…", time = this.clock()) {
    if (this.active) this.finish("Complete", time);
    this.active = { name, time, detail };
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
    return this.steps.map((step) => ({ ...step }));
  }

  publish() {
    this.onChange(this.snapshot());
  }
}
