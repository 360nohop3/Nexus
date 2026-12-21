const cache = (globalThis.__nexusModes ??= new Map());
export function observe(model, mode, now = Date.now()) {
  if (
    typeof model !== "string" ||
    !model ||
    model.length > 200 ||
    !["native", "emulated", "none"].includes(mode)
  )
    return;
  cache.delete(model);
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  cache.set(model, { mode, until: now + 3600000 });
}
export function modeFor(model, now = Date.now()) {
  const row = cache.get(model);
  if (row?.until > now) return row.mode;
  cache.delete(model);
  return "unknown";
}
export function capabilities(model, python) {
  const fal = !!process.env.FAL_KEY?.trim(),
    open = !!process.env.OPENAI_API_KEY?.trim();
  return {
    image: fal ? "Fal" : open ? "OpenAI" : null,
    video: fal,
    speech: open,
    search: process.env.TAVILY_API_KEY?.trim() ? "Tavily" : "Tavily keyless",
    documents: process.env.NEXUS_DOCUMENTS === "1",
    chat: !!process.env.ARENA_API_KEY?.trim(),
    python,
    zip: true,
    fileTools: true,
    toolMode: modeFor(model),
  };
}
