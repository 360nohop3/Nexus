// Interactive widget protocol: schema, validation and streaming-safe parsing.
// Pure (no DOM) so prompt building, tests and both UIs share one definition.
//
// The model writes a fenced block in its reply:
//
//   ```nexus-widget
//   {"type":"poll","title":"Ship on Friday?","options":["Yes","No"]}
//   ```
//
// The UI strips that fence from the prose and mounts a real interactive
// widget in its place. Specs are untrusted model output: every field is
// validated and capped here before any renderer touches it.

import { CHART_KINDS, KIND_LABEL, normalizeKind, normalizePalette, normalizeSurface } from "./charts.mjs";

export const MAX_WIDGETS = 6;
export const MAX_SPEC_CHARS = 60000;
export const MAX_HTML_CHARS = 120000;

// Every widget type with a one-line purpose (used in the system prompt) and
// the fields it accepts. `send` marks widgets whose clicks become a message.
export const WIDGET_TYPES = {
  poll: {
    send: true,
    purpose: "Poll / vote with one or several options and live tallies in place.",
    fields: ["title", "options", "multi", "note"],
  },
  mcq: {
    send: true,
    purpose: "One multiple-choice question with instant right/wrong feedback.",
    fields: ["title", "question", "options", "explanation"],
  },
  quiz: {
    send: false,
    purpose: "Multi-question quiz session with score and per-question explanations.",
    fields: ["title", "questions", "note"],
  },
  pick: {
    send: true,
    purpose: "Visual pick-one card grid (thumbnails, palettes, or options with detail).",
    fields: ["title", "options", "note"],
  },
  chips: {
    send: true,
    purpose: "Quick-reply chips for the next step.",
    fields: ["title", "options"],
  },
  form: {
    send: true,
    purpose: "Structured form (text/number/date/select/textarea) that submits as one message.",
    fields: ["title", "fields", "submitLabel", "note"],
  },
  rating: {
    send: true,
    purpose: "1–5 (or custom) star/number rating with an optional comment.",
    fields: ["title", "scale", "labels", "note"],
  },
  flashcards: {
    send: false,
    purpose: "Flip-through flashcards for revision.",
    fields: ["title", "cards", "note"],
  },
  tutor: {
    send: false,
    purpose: "Hint-by-hint tutor: reveals one hint at a time, answer last.",
    fields: ["title", "question", "steps", "answer", "note"],
  },
  quizfile: {
    send: false,
    purpose: "Quiz generated from an attached file, labelled with the source name.",
    fields: ["title", "source", "questions", "note"],
  },
  timeline: {
    send: false,
    purpose: "Interactive vertical timeline of events.",
    fields: ["title", "events", "note"],
  },
  conceptmap: {
    send: false,
    purpose: "Concept map: nodes and labelled edges.",
    fields: ["title", "nodes", "edges", "note"],
  },
  chart: {
    send: false,
    purpose: `Interactive chart. ${CHART_KINDS.length} kinds: ${CHART_KINDS.map((kind) => KIND_LABEL[kind].toLowerCase()).join(", ")}. Tap expands to full screen.`,
    fields: ["title", "kind", "series", "categories", "points", "candles", "tasks", "tree", "xLabel", "yLabel", "palette", "surface", "versus", "note"],
  },
  compare: {
    send: false,
    purpose: "Comparison table of options against criteria, with a pick action. Column headers sort; cells that differ from the first column are marked.",
    fields: ["title", "columns", "rows", "note"],
  },
  sheet: {
    send: true,
    purpose: "Mini spreadsheet: editable cells, sortable columns, a row filter, totals over the visible rows, and 'send to Nexus'.",
    fields: ["title", "columns", "rows", "note"],
  },
  map: {
    send: false,
    purpose: "Map of points (lat/lng) with a list and links out.",
    fields: ["title", "points", "zoom", "note"],
  },
  schedule: {
    send: true,
    purpose: "Slot picker: days × times, choose one and send it.",
    fields: ["title", "slots", "duration", "note"],
  },
  diff: {
    send: false,
    purpose: "Line diff viewer between two versions, with a unified/split toggle.",
    fields: ["title", "before", "after", "filename", "note"],
  },
  imagevariants: {
    send: true,
    purpose: "Grid of image variants to pick from (URLs or base64 data).",
    fields: ["title", "images", "note"],
  },
  stylepicker: {
    send: true,
    purpose: "Style/palette chooser with swatches.",
    fields: ["title", "styles", "note"],
  },
  slides: {
    send: false,
    purpose: "Slide deck viewer with keyboard/arrow navigation.",
    fields: ["title", "slides", "note"],
  },
  storybook: {
    send: false,
    purpose: "Page-by-page story reader.",
    fields: ["title", "pages", "note"],
  },
  audio: {
    send: false,
    purpose: "Audio overview player with transcript.",
    fields: ["title", "src", "transcript", "duration", "note"],
  },
  miniapp: {
    send: false,
    purpose: "Self-contained HTML mini-app/game in a sandboxed frame.",
    fields: ["title", "html", "note"],
  },
  playground: {
    send: true,
    purpose: "Editable code playground that runs HTML/CSS/JS in a sandbox.",
    fields: ["title", "language", "code", "note"],
  },
  booking: {
    send: true,
    purpose: "Booking/availability cards with a choose action.",
    fields: ["title", "items", "note"],
  },
  products: {
    send: true,
    purpose: "Product cards with price and a pick action.",
    fields: ["title", "items", "note"],
  },
  recipe: {
    send: false,
    purpose: "Recipe card: meta, ingredient checkboxes, steps.",
    fields: ["title", "meta", "ingredients", "steps", "note"],
  },
  itinerary: {
    send: false,
    purpose: "Multi-day trip itinerary with per-day items.",
    fields: ["title", "days", "note"],
  },
  board: {
    send: true,
    purpose: "Task board: columns of cards you can move, then send the plan.",
    fields: ["title", "columns", "note"],
  },
  recap: {
    send: false,
    purpose: "Run recap: what ran, what it produced, in order.",
    fields: ["title", "steps", "note"],
  },
  calculator: {
    send: false,
    purpose: "Reactive calculator: inputs (number, slider, select, toggle) recompute outputs and a bar breakdown in place, with no model turn and no eval.",
    fields: ["title", "inputs", "outputs", "breakdown", "note"],
  },
  dashboard: {
    send: false,
    purpose: "KPI dashboard in one card: up to six metric cards with a labelled delta only when a baseline is given, a trend line, and a small table.",
    fields: ["title", "kpis", "trend", "table", "note"],
  },
  flowchart: {
    send: false,
    purpose: "Process or architecture diagram: shaped nodes on layered rows, labelled directional edges, orthogonal routing that never crosses a box, cycles drawn back along the bottom.",
    fields: ["title", "nodes", "edges", "note"],
  },
  onboarding: {
    send: true,
    purpose: "Sequential onboarding questions to personalise the workspace.",
    fields: ["title", "questions", "note"],
  },
  checkin: {
    send: true,
    purpose: "Daily check-in: a couple of quick scaled questions.",
    fields: ["title", "questions", "note"],
  },
  goal: {
    send: true,
    purpose: "Goal tracker with progress bars and +/- updates.",
    fields: ["title", "goals", "note"],
  },
};

export const WIDGET_NAMES = Object.keys(WIDGET_TYPES);

const str = (v, max = 400) =>
  typeof v === "string" ? v.slice(0, max).trim() : typeof v === "number" ? String(v) : "";
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : null);
const arr = (v, max = 24) => (Array.isArray(v) ? v.slice(0, max) : []);
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);

function option(raw, maxLabel = 160) {
  if (typeof raw === "string") return { label: str(raw, maxLabel) };
  if (!raw || typeof raw !== "object") return null;
  const label = str(raw.label ?? raw.text ?? raw.name ?? raw.title, maxLabel);
  if (!label) return null;
  const out = { label };
  const detail = str(raw.detail ?? raw.description ?? raw.why, 400);
  if (detail) out.detail = detail;
  const correct = raw.correct === true ? true : undefined;
  if (correct) out.correct = true;
  const image = str(raw.image ?? raw.src ?? raw.url, 4096);
  if (image) out.image = image;
  const value = str(raw.value, 200);
  if (value) out.value = value;
  return out;
}

function options(raw, max = 12) {
  return arr(raw, max).map((o) => option(o)).filter(Boolean);
}

const QUESTION = (raw) => {
  if (!raw || typeof raw !== "object") return null;
  const q = str(raw.q ?? raw.question ?? raw.title, 300);
  const opts = options(raw.options);
  if (!q || opts.length < 2) return null;
  const answerIndex = num(raw.answer ?? raw.correct);
  const answer =
    answerIndex != null && answerIndex >= 0 && answerIndex < opts.length ? Math.floor(answerIndex) : null;
  const why = str(raw.why ?? raw.explanation, 500);
  return { q, options: opts, ...(answer != null ? { answer } : {}), ...(why ? { why } : {}) };
};

const questions = (raw, max = 12) => arr(raw, max).map(QUESTION).filter(Boolean);

export function normalizeWidget(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const type = str(raw.type, 40).toLowerCase();
  if (!WIDGET_TYPES[type]) return null;
  const base = { type };
  const title = str(raw.title, 180);
  if (title) base.title = title;
  const note = str(raw.note ?? raw.caption, 400);
  if (note) base.note = note;

  switch (type) {
    case "poll": {
      const opts = options(raw.options, 10);
      if (opts.length < 2) return null;
      return { ...base, options: opts, multi: raw.multi === true };
    }
    case "mcq": {
      const opts = options(raw.options, 8);
      const q = str(raw.question ?? raw.title, 300);
      if (opts.length < 2) return null;
      return {
        ...base,
        question: q || title || "Choose one",
        options: opts,
        ...(str(raw.explanation, 500) ? { explanation: str(raw.explanation, 500) } : {}),
      };
    }
    case "quiz":
    case "quizfile": {
      const qs = questions(raw.questions);
      if (!qs.length) return null;
      const out = { ...base, questions: qs };
      if (type === "quizfile") out.source = str(raw.source, 180);
      return out;
    }
    case "pick": {
      const opts = options(raw.options, 8);
      if (opts.length < 2) return null;
      return { ...base, options: opts };
    }
    case "chips": {
      const opts = options(raw.options, 8);
      if (!opts.length) return null;
      return { ...base, options: opts };
    }
    case "form": {
      const fields = arr(raw.fields, 10)
        .map((f) => {
          if (!f || typeof f !== "object") return null;
          const label = str(f.label ?? f.name, 120);
          const name = str(f.name ?? f.label, 60).replace(/[^\w .-]/g, "");
          if (!label || !name) return null;
          const ftype = oneOf(String(f.type || "text").toLowerCase(), ["text", "number", "date", "time", "select", "textarea", "email"], "text");
          const out = { name, label, type: ftype };
          if (ftype === "select") {
            const opts = options(f.options, 12).map((o) => o.label);
            if (opts.length) out.options = opts;
            else out.type = "text";
          }
          const ph = str(f.placeholder, 120);
          if (ph) out.placeholder = ph;
          if (f.required === true) out.required = true;
          return out;
        })
        .filter(Boolean);
      if (!fields.length) return null;
      return { ...base, fields, submitLabel: str(raw.submitLabel, 40) || "Send" };
    }
    case "rating": {
      const scale = num(raw.scale);
      return {
        ...base,
        scale: scale != null && scale >= 3 && scale <= 10 ? Math.floor(scale) : 5,
        labels: raw.labels && typeof raw.labels === "object"
          ? { low: str(raw.labels.low, 60), high: str(raw.labels.high, 60) }
          : undefined,
      };
    }
    case "flashcards": {
      const cards = arr(raw.cards, 40)
        .map((c) => {
          if (!c || typeof c !== "object") return null;
          const front = str(c.front ?? c.q ?? c.term, 300);
          const back = str(c.back ?? c.a ?? c.definition, 1200);
          return front && back ? { front, back } : null;
        })
        .filter(Boolean);
      return cards.length ? { ...base, cards } : null;
    }
    case "tutor": {
      const steps = arr(raw.steps, 8)
        .map((s) => {
          const t = str(typeof s === "string" ? s : s?.hint ?? s?.text, 500);
          const detail = str(s?.detail, 800);
          return t ? { hint: t, ...(detail ? { detail } : {}) } : null;
        })
        .filter(Boolean);
      const answer = str(raw.answer, 800);
      if (!steps.length && !answer) return null;
      return { ...base, ...(str(raw.question, 400) ? { question: str(raw.question, 400) } : {}), steps, ...(answer ? { answer } : {}) };
    }
    case "timeline": {
      const events = arr(raw.events, 30)
        .map((e) => {
          if (!e || typeof e !== "object") return null;
          const label = str(e.when ?? e.date ?? e.time, 60);
          const t = str(e.title ?? e.event ?? e.label, 200);
          if (!t) return null;
          const detail = str(e.detail ?? e.description, 600);
          return { when: label, title: t, ...(detail ? { detail } : {}) };
        })
        .filter(Boolean);
      return events.length ? { ...base, events } : null;
    }
    case "conceptmap": {
      const nodes = arr(raw.nodes, 24)
        .map((n) => {
          if (!n || typeof n !== "object") return null;
          const id = str(n.id ?? n.label, 40);
          const label = str(n.label ?? n.id, 120);
          if (!id || !label) return null;
          return { id, label, group: str(n.group, 40) };
        })
        .filter(Boolean);
      if (nodes.length < 2) return null;
      const ids = new Set(nodes.map((n) => n.id));
      const edges = arr(raw.edges, 60)
        .map((e) => {
          if (Array.isArray(e)) return e.length >= 2 && ids.has(String(e[0])) && ids.has(String(e[1]))
            ? { from: String(e[0]), to: String(e[1]), label: str(e[2], 60) }
            : null;
          if (e && typeof e === "object") {
            const from = str(e.from ?? e.source, 40);
            const to = str(e.to ?? e.target, 40);
            return ids.has(from) && ids.has(to) ? { from, to, label: str(e.label, 60) } : null;
          }
          return null;
        })
        .filter(Boolean);
      return { ...base, nodes, edges };
    }
    case "chart": {
      const kind = normalizeKind(raw.kind);
      const palette = normalizePalette(raw.palette);
      // paper only when asked for: the default stays the app's dark glass
      const surface = normalizeSurface(raw.surface) === "light" ? "light" : undefined;
      const categories = arr(raw.categories ?? raw.labels ?? raw.x, 60).map((c) => str(c, 60)).filter(Boolean);
      const series = arr(raw.series, 6)
        .map((s) => {
          if (!s || typeof s !== "object") return null;
          const name = str(s.name ?? s.label, 60) || "Series";
          let values = arr(s.values ?? s.data, 80).map((v) => num(v)).filter((v) => v != null);
          if (!values.length) {
            values = arr(s.points, 80)
              .map((p) => (Array.isArray(p) ? num(p[1]) : num(p?.y)))
              .filter((v) => v != null);
          }
          return values.length ? { name, values } : null;
        })
        .filter(Boolean);

      // x/y pairs for scatter and bubble (optionally a third size value)
      const points = arr(raw.points, 240)
        .map((p) => {
          if (Array.isArray(p)) {
            const x = num(p[0]);
            const y = num(p[1]);
            if (x == null || y == null) return null;
            const size = num(p[2]);
            return size == null ? [x, y] : [x, y, size];
          }
          if (p && typeof p === "object") {
            const x = num(p.x ?? p.a);
            const y = num(p.y ?? p.b);
            if (x == null || y == null) return null;
            const size = num(p.r ?? p.size ?? p.z);
            return size == null ? [x, y] : [x, y, size];
          }
          return null;
        })
        .filter(Boolean);

      // OHLC for candlesticks
      const candles = arr(raw.candles, 80)
        .map((c) => {
          if (!c || typeof c !== "object") return null;
          const open = num(c.open ?? c.o);
          const high = num(c.high ?? c.h);
          const low = num(c.low ?? c.l);
          const close = num(c.close ?? c.c);
          if ([open, high, low, close].some((v) => v == null)) return null;
          return { label: str(c.label ?? c.date ?? c.name, 40), open, high, low, close };
        })
        .filter(Boolean);

      // start/end spans for Gantt
      const tasks = arr(raw.tasks, 40)
        .map((t) => {
          if (!t || typeof t !== "object") return null;
          const name = str(t.name ?? t.label, 80);
          const start = num(t.start ?? t.from);
          const end = num(t.end ?? t.to);
          const duration = num(t.duration);
          if (!name || start == null) return null;
          const finish = end != null ? end : duration != null ? start + duration : null;
          if (finish == null) return null;
          return { name, start, end: finish };
        })
        .filter(Boolean);

      // flat hierarchy for treemap and sunburst
      const tree = arr(raw.tree ?? raw.nodes, 80)
        .map((n) => {
          if (!n || typeof n !== "object") return null;
          const name = str(n.name ?? n.label ?? n.id, 60);
          const value = num(n.value ?? n.size);
          if (!name || value == null) return null;
          return { name, value: Math.abs(value), parent: str(n.parent, 60) };
        })
        .filter(Boolean);

      if (!series.length && !points.length && !candles.length && !tree.length && !tasks.length) return null;

      const out = {
        ...base,
        kind,
        categories: categories.length
          ? categories
          : (series[0]?.values || candles.map((c) => c.label) || tree.map((n) => n.name)).map((c, i) => String(c || i + 1)),
        series,
        palette,
      };
      if (surface) out.surface = surface;
      if (points.length) out.points = points;
      if (candles.length) out.candles = candles;
      if (tasks.length) out.tasks = tasks;
      if (tree.length) out.tree = tree;
      const xLabel = str(raw.xLabel, 60);
      const yLabel = str(raw.yLabel, 60);
      if (xLabel) out.xLabel = xLabel;
      if (yLabel) out.yLabel = yLabel;
      if (raw.versus === true || raw.versus === "true") out.versus = true;
      return out;
    }
    case "compare": {
      const columns = arr(raw.columns, 5)
        .map((c) => (typeof c === "string" ? { name: c } : c && typeof c === "object" ? { name: str(c.name ?? c.label, 80), ...(str(c.detail, 200) ? { detail: str(c.detail, 200) } : {}) } : null))
        .filter((c) => c && c.name);
      if (columns.length < 2) return null;
      const rows = arr(raw.rows, 24)
        .map((r) => {
          if (!r || typeof r !== "object") return null;
          const label = str(r.label ?? r.feature, 160);
          if (!label) return null;
          const values = arr(r.values, columns.length).map((v) => str(v, 200));
          while (values.length < columns.length) values.push("");
          return { label, values };
        })
        .filter(Boolean);
      return rows.length ? { ...base, columns, rows } : null;
    }
    case "sheet": {
      const columns = arr(raw.columns, 10).map((c) => str(c, 60)).filter(Boolean);
      if (columns.length < 2) return null;
      const rows = arr(raw.rows, 40).map((r) => arr(r, columns.length).map((c) => str(c, 80)));
      return { ...base, columns, rows };
    }
    case "map": {
      const points = arr(raw.points, 30)
        .map((p) => {
          if (!p || typeof p !== "object") return null;
          const lat = num(p.lat ?? p.latitude);
          const lng = num(p.lng ?? p.lon ?? p.longitude);
          if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
          const name = str(p.name ?? p.label, 120);
          if (!name) return null;
          const detail = str(p.detail ?? p.description, 300);
          return { name, lat, lng, ...(detail ? { detail } : {}) };
        })
        .filter(Boolean);
      if (!points.length) return null;
      const zoom = num(raw.zoom);
      return { ...base, points, zoom: zoom != null && zoom >= 1 && zoom <= 18 ? Math.floor(zoom) : null };
    }
    case "schedule": {
      const slots = arr(raw.slots, 24)
        .map((s) => {
          if (!s || typeof s !== "object") return null;
          const day = str(s.day ?? s.date, 40);
          const time = str(s.time, 30);
          if (!day || !time) return null;
          const label = str(s.label, 80);
          return { day, time, ...(label ? { label } : {}) };
        })
        .filter(Boolean);
      return slots.length ? { ...base, slots, duration: str(raw.duration, 40) } : null;
    }
    case "diff": {
      const before = typeof raw.before === "string" ? raw.before.slice(0, 20000) : "";
      const after = typeof raw.after === "string" ? raw.after.slice(0, 20000) : "";
      if (!before && !after) return null;
      return { ...base, before, after, filename: str(raw.filename, 120) };
    }
    case "imagevariants": {
      const images = arr(raw.images, 8)
        .map((i) => {
          if (!i || typeof i !== "object") return null;
          const label = str(i.label ?? i.name, 80);
          const raw_src = typeof i.src === "string" ? i.src : typeof i.data === "string" ? `data:image/png;base64,${i.data}` : "";
          if (!label || !/^(data:image\/|https?:\/\/|\/)/.test(raw_src)) return null;
          return { label, src: raw_src.slice(0, 3_000_000) };
        })
        .filter(Boolean);
      return images.length ? { ...base, images } : null;
    }
    case "stylepicker": {
      const styles = arr(raw.styles, 8)
        .map((s) => {
          if (!s || typeof s !== "object") return null;
          const name = str(s.name ?? s.label, 60);
          if (!name) return null;
          const palette = arr(s.palette, 6)
            .map((c) => str(c, 20))
            .filter((c) => /^#[0-9a-f]{3,8}$/i.test(c));
          return { name, ...(str(s.description, 200) ? { description: str(s.description, 200) } : {}), palette };
        })
        .filter(Boolean);
      return styles.length ? { ...base, styles } : null;
    }
    case "slides": {
      const slides = arr(raw.slides, 30)
        .map((s) => {
          if (!s || typeof s !== "object") return null;
          const t = str(s.title, 160);
          const bullets = arr(s.bullets, 10).map((b) => str(b, 240)).filter(Boolean);
          const body = str(s.body ?? s.text, 1200);
          if (!t && !bullets.length && !body) return null;
          return { title: t, bullets, ...(body ? { body } : {}) };
        })
        .filter(Boolean);
      return slides.length ? { ...base, slides } : null;
    }
    case "storybook": {
      const pages = arr(raw.pages, 30)
        .map((p) => {
          if (typeof p === "string") return str(p, 800) ? { text: str(p, 800) } : null;
          if (!p || typeof p !== "object") return null;
          const text = str(p.text ?? p.body, 800);
          if (!text) return null;
          const caption = str(p.caption, 120);
          return { text, ...(caption ? { caption } : {}) };
        })
        .filter(Boolean);
      return pages.length ? { ...base, pages } : null;
    }
    case "audio": {
      const src = str(raw.src, 8192);
      const transcript = str(raw.transcript, 8000);
      if (!src && !transcript) return null;
      return {
        ...base,
        ...(src && /^(data:audio\/|https?:\/\/|\/)/.test(src) ? { src } : {}),
        transcript,
        duration: str(raw.duration, 20),
      };
    }
    case "miniapp": {
      const html = typeof raw.html === "string" ? raw.html.slice(0, MAX_HTML_CHARS) : "";
      if (!html) return null;
      return { ...base, html };
    }
    case "playground": {
      const code = typeof raw.code === "string" ? raw.code.slice(0, MAX_HTML_CHARS) : "";
      if (!code) return null;
      return { ...base, language: oneOf(String(raw.language || "html").toLowerCase(), ["html", "js", "css"], "html"), code };
    }
    case "booking": {
      const items = arr(raw.items, 12)
        .map((i) => {
          if (!i || typeof i !== "object") return null;
          const name = str(i.name ?? i.title, 120);
          if (!name) return null;
          return {
            name,
            ...(str(i.detail, 300) ? { detail: str(i.detail, 300) } : {}),
            ...(str(i.time ?? i.when, 60) ? { time: str(i.time ?? i.when, 60) } : {}),
            ...(str(i.price, 40) ? { price: str(i.price, 40) } : {}),
          };
        })
        .filter(Boolean);
      return items.length ? { ...base, items } : null;
    }
    case "products": {
      const items = arr(raw.items, 12)
        .map((i) => {
          if (!i || typeof i !== "object") return null;
          const name = str(i.name ?? i.title, 120);
          if (!name) return null;
          const url = str(i.url, 2048);
          const image = str(i.image ?? i.imageUrl, 3000);
          return {
            name,
            ...(str(i.price, 40) ? { price: str(i.price, 40) } : {}),
            ...(str(i.detail, 200) ? { detail: str(i.detail, 200) } : {}),
            ...(image && /^(data:image\/|https?:\/\/)/.test(image) ? { image } : {}),
            ...(url && /^https?:\/\//.test(url) ? { url } : {}),
          };
        })
        .filter(Boolean);
      return items.length ? { ...base, items } : null;
    }
    case "recipe": {
      const ingredients = arr(raw.ingredients, 30).map((i) => str(i, 200)).filter(Boolean);
      const steps = arr(raw.steps, 20).map((s) => (typeof s === "string" ? str(s, 400) : str(s?.text ?? s?.step, 400))).filter(Boolean);
      if (!ingredients.length && !steps.length) return null;
      const meta = raw.meta && typeof raw.meta === "object" ? raw.meta : {};
      return {
        ...base,
        meta: {
          serves: str(meta.serves, 40),
          time: str(meta.time, 40),
          level: str(meta.level, 40),
        },
        ingredients,
        steps,
      };
    }
    case "itinerary": {
      const days = arr(raw.days, 14)
        .map((d, i) => {
          if (!d || typeof d !== "object") return null;
          const title = str(d.title ?? d.label, 120) || `Day ${i + 1}`;
          const items = arr(d.items, 12)
            .map((it) =>
              it && typeof it === "object"
                ? { time: str(it.time, 30), title: str(it.title ?? it.name, 160), ...(str(it.detail, 300) ? { detail: str(it.detail, 300) } : {}) }
                : null,
            )
            .filter((it) => it && it.title);
          return { title, items };
        })
        .filter(Boolean);
      return days.length ? { ...base, days } : null;
    }
    case "board": {
      const columns = arr(raw.columns, 5)
        .map((c) => {
          if (!c || typeof c !== "object") return null;
          const name = str(c.name ?? c.title, 60);
          if (!name) return null;
          const cards = arr(c.cards, 20)
            .map((cd) => str(typeof cd === "string" ? cd : cd?.title ?? cd?.text, 200))
            .filter(Boolean);
          return { name, cards };
        })
        .filter(Boolean);
      return columns.length ? { ...base, columns } : null;
    }
    case "recap": {
      const steps = arr(raw.steps, 24)
        .map((s) => {
          if (!s || typeof s !== "object") return null;
          const label = str(s.label ?? s.title, 120);
          if (!label) return null;
          return {
            label,
            state: oneOf(String(s.state || "done").toLowerCase(), ["done", "failed", "running", "queued"], "done"),
            ...(str(s.detail, 300) ? { detail: str(s.detail, 300) } : {}),
          };
        })
        .filter(Boolean);
      return steps.length ? { ...base, steps, artifacts: arr(raw.artifacts, 12).map((a) => str(a, 160)).filter(Boolean) } : null;
    }
    case "onboarding": {
      const qs = questions(raw.questions).map(({ options: opts, ...rest }) => ({ ...rest, options: opts }));
      if (!qs.length) return null;
      return { ...base, questions: qs };
    }
    case "checkin": {
      const qs = arr(raw.questions, 6)
        .map((q) => {
          if (!q || typeof q !== "object") return null;
          const text = str(q.q ?? q.question ?? q.label, 200);
          const opts = options(q.options, 6);
          if (!text || opts.length < 2) return null;
          return { q: text, options: opts };
        })
        .filter(Boolean);
      return qs.length ? { ...base, questions: qs } : null;
    }
    case "goal": {
      const goals = arr(raw.goals, 10)
        .map((g) => {
          if (!g || typeof g !== "object") return null;
          const name = str(g.name ?? g.title ?? g.label, 120);
          if (!name) return null;
          const target = num(g.target);
          const current = num(g.current);
          return {
            name,
            target: target != null && target > 0 ? target : 10,
            current: current != null && current >= 0 ? current : 0,
            unit: str(g.unit, 16),
          };
        })
        .filter(Boolean);
      return goals.length ? { ...base, goals } : null;
    }
    case "calculator": {
      const inputs = arr(raw.inputs, 12)
        .map((input, index) => {
          if (!input || typeof input !== "object") return null;
          const key = (str(input.key ?? input.id ?? input.name, 24) || `x${index + 1}`).replace(/[^A-Za-z0-9_]/g, "") || `x${index + 1}`;
          const label = str(input.label ?? input.name, 80) || key;
          const kind = oneOf(String(input.type ?? input.kind ?? "number").toLowerCase(), ["number", "slider", "select", "toggle"], "number");
          const raw = num(input.value ?? input.default) ?? 0;
          const item = { key, label, type: kind };
          const unit = str(input.unit, 12);
          if (unit) item.unit = unit;
          if (kind === "number" || kind === "slider") {
            const min = num(input.min);
            const max = num(input.max);
            const step = num(input.step);
            item.step = step != null && step > 0 ? step : 1;
            if (kind === "slider") {
              // a slider needs a track: fall back to 0–100, never to a guess about the data
              item.min = min != null ? min : 0;
              item.max = max != null && max > item.min ? max : item.min + 100;
              item.value = Math.min(item.max, Math.max(item.min, raw));
            } else {
              if (min != null) item.min = min;
              if (max != null) item.max = max;
              item.value = raw;
            }
          } else if (kind === "select") {
            item.options = arr(input.options, 8)
              .map((option, i) => {
                if (option && typeof option === "object") {
                  const text = str(option.label ?? option.name, 60);
                  if (!text) return null;
                  return { label: text, value: num(option.value) ?? i + 1 };
                }
                const text = str(option, 60);
                return text ? { label: text, value: i + 1 } : null;
              })
              .filter(Boolean);
            if (item.options.length < 2) return null;
            item.value = item.options[0].value;
          } else {
            item.value = input.value === true || raw !== 0 ? 1 : 0;
          }
          return item;
        })
        .filter(Boolean);
      const outputs = arr(raw.outputs, 8)
        .map((output) => {
          if (!output || typeof output !== "object") return null;
          const label = str(output.label ?? output.name, 80);
          const formula = str(output.formula ?? output.expr, 300);
          if (!label || !formula) return null;
          return {
            label,
            formula,
            unit: str(output.unit, 12),
            decimals: Math.min(4, Math.max(0, num(output.decimals) ?? 0)),
          };
        })
        .filter(Boolean);
      const breakdown = arr(raw.breakdown ?? raw.bars, 8)
        .map((row) => {
          if (!row || typeof row !== "object") return null;
          const label = str(row.label ?? row.name, 80);
          const formula = str(row.formula ?? row.expr, 300);
          return label && formula ? { label, formula } : null;
        })
        .filter(Boolean);
      if (!inputs.length || !outputs.length) return null;
      return { ...base, inputs, outputs, ...(breakdown.length ? { breakdown } : {}) };
    }
    case "dashboard": {
      const kpis = arr(raw.kpis ?? raw.metrics, 6)
        .map((kpi) => {
          if (!kpi || typeof kpi !== "object") return null;
          const label = str(kpi.label ?? kpi.name, 60);
          const value = num(kpi.value);
          if (!label || value == null) return null;
          const out = { label, value, unit: str(kpi.unit, 12) };
          const delta = num(kpi.delta);
          if (delta != null) {
            out.delta = delta;
            // a delta without a stated baseline is not a claim we can make
            out.baseline = str(kpi.baseline ?? kpi.vs, 60);
          }
          return out;
        })
        .filter(Boolean);
      const trendValues = arr(raw.trend?.values ?? raw.trend, 60)
        .map((v) => num(v))
        .filter((v) => v != null);
      const trend = trendValues.length >= 2
        ? {
            label: str(raw.trend?.label, 60),
            values: trendValues,
            categories: arr(raw.trend?.categories, 60).map((c) => str(c, 40)),
          }
        : null;
      const columns = arr(raw.table?.columns ?? raw.columns, 8).map((c) => str(c, 40)).filter(Boolean);
      const rows = arr(raw.table?.rows ?? raw.rows, 8)
        .map((row) => (Array.isArray(row) ? row.slice(0, columns.length || 8).map((cell) => String(cell ?? "").slice(0, 80)) : null))
        .filter(Boolean);
      const table = columns.length && rows.length ? { columns, rows } : null;
      if (!kpis.length && !trend && !table) return null;
      return { ...base, kpis, ...(trend ? { trend } : {}), ...(table ? { table } : {}) };
    }
    case "flowchart": {
      const shapes = new Set(["rect", "rounded", "decision", "cylinder"]);
      const seen = new Set();
      const nodes = arr(raw.nodes, 40)
        .map((n, i) => {
          if (!n || typeof n !== "object") return null;
          const label = str(n.label ?? n.name ?? n.id, 120);
          if (!label) return null;
          let id = str(n.id ?? n.key, 40).replace(/[^A-Za-z0-9_.-]/g, "");
          if (!id || seen.has(id)) id = `n${i + 1}`;
          while (seen.has(id)) id = `${id}_`;
          seen.add(id);
          const shape = str(n.shape, 20).toLowerCase();
          const detail = str(n.detail ?? n.description, 160);
          return {
            id,
            label,
            shape: shapes.has(shape) ? shape : "rounded",
            ...(detail ? { detail } : {}),
          };
        })
        .filter(Boolean);
      if (nodes.length < 2) return null;
      const ids = new Set(nodes.map((n) => n.id));
      const edges = arr(raw.edges, 80)
        .map((e) => {
          if (Array.isArray(e)) return e.length >= 2 && ids.has(String(e[0])) && ids.has(String(e[1]))
            ? { from: String(e[0]), to: String(e[1]), label: str(e[2], 60) }
            : null;
          if (e && typeof e === "object") {
            const from = str(e.from ?? e.source, 40);
            const to = str(e.to ?? e.target, 40);
            return ids.has(from) && ids.has(to) ? { from, to, label: str(e.label, 60) } : null;
          }
          return null;
        })
        .filter(Boolean);
      if (!edges.length) return null;
      return { ...base, nodes, edges };
    }
    default:
      return null;
  }
}

/* ---------- parsing ---------- */

const FENCE = /```(?:nexus-widget|widget)[ \t]*\r?\n([\s\S]*?)```/g;
const OPEN_FENCE = /```(?:nexus-widget|widget)[ \t]*\r?\n[\s\S]*$/;

export function parseWidgetJson(text) {
  const raw = String(text || "").trim();
  if (!raw || raw.length > MAX_SPEC_CHARS) return null;
  // Tolerate a trailing comma before a closing brace/bracket (models do this).
  const cleaned = raw.replace(/,\s*([}\]])/g, "$1");
  let value;
  try {
    value = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      value = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return normalizeWidget(value);
}

// Split a finished reply into text and widget segments.
export function parseWidgets(text) {
  const source = String(text || "");
  const segments = [];
  let last = 0;
  let count = 0;
  for (const match of source.matchAll(FENCE)) {
    const [whole, body] = match;
    const index = match.index ?? 0;
    if (count >= MAX_WIDGETS) break;
    if (index > last) segments.push({ kind: "text", text: source.slice(last, index) });
    const spec = parseWidgetJson(body);
    if (spec) {
      segments.push({ kind: "widget", spec });
      count += 1;
    }
    last = index + whole.length;
  }
  if (last < source.length) segments.push({ kind: "text", text: source.slice(last) });
  // Text-only replies keep their original shape (no empty segment noise).
  return segments.length ? segments : [{ kind: "text", text: source }];
}

// Prose with widget fences removed — what should ever reach a markdown
// renderer. An unclosed trailing fence is dropped too, so a half-streamed
// spec never flashes as a code block.
export function stripWidgets(text) {
  const source = String(text || "");
  const withoutComplete = source.replace(FENCE, "");
  return withoutComplete.replace(OPEN_FENCE, "").replace(/\s+$/, "");
}

export function widgetSpecs(text) {
  return parseWidgets(text)
    .filter((s) => s.kind === "widget")
    .map((s) => s.spec);
}

// Incremental filter for streaming UIs: feed it deltas, receive display-safe
// text plus any widgets that completed. Keeps a fence's contents out of the
// visible answer even when the fence spans many chunks.
export function createWidgetStream(onWidget) {
  let buffer = "";
  let inFence = false;
  let emitted = 0;
  const FLUSH_MIN = 24;
  return {
    push(delta) {
      const chunk = String(delta || "");
      if (!chunk) return "";
      buffer += chunk;
      let out = "";
      for (;;) {
        if (!inFence) {
          const open = buffer.indexOf("```nexus-widget", Math.max(0, emitted - 3));
          const openAlt = buffer.indexOf("```widget", Math.max(0, emitted - 3));
          const at = [open, openAlt].filter((i) => i >= 0).sort((a, b) => a - b)[0];
          if (at == null) {
            // hold back a possible partial fence opener
            const safeEnd = Math.max(emitted, buffer.length - 16);
            if (buffer.length - emitted > FLUSH_MIN) {
              out += buffer.slice(emitted, safeEnd);
              emitted = safeEnd;
            }
            break;
          }
          if (at > emitted) {
            out += buffer.slice(emitted, at);
          }
          emitted = at;
          inFence = true;
        } else {
          const newline = buffer.indexOf("\n", emitted);
          const close = buffer.indexOf("```", newline < 0 ? emitted + 12 : newline + 1);
          if (close < 0) break;
          const body = buffer.slice(newline < 0 ? close : newline + 1, close);
          const spec = parseWidgetJson(body);
          if (spec && typeof onWidget === "function") onWidget(spec);
          emitted = close + 3;
          inFence = false;
          // swallow a single newline right after the fence
          if (buffer[emitted] === "\n") {
            emitted += 1;
          }
        }
      }
      return out;
    },
    // Flush whatever safe text is left (call on done).
    end() {
      const rest = buffer.slice(emitted);
      emitted = buffer.length;
      inFence = false;
      return stripWidgets(rest);
    },
  };
}
