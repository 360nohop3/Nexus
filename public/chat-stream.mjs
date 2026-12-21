export async function consumeNdjson(body, onEvent) {
  if (!body || typeof body.pipeThrough !== "function")
    throw Error("Chat API returned an empty stream.");
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let result;
  const consumeLine = (line) => {
    if (!line.trim()) return false;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      throw Error("Chat stream contained an invalid event. Please retry.");
    }
    if (!event || typeof event !== "object" || Array.isArray(event))
      throw Error("Chat stream contained an invalid event. Please retry.");
    if (event.error !== undefined) {
      if (typeof event.error !== "string" || !event.error.trim())
        throw Error("Chat stream contained an invalid event. Please retry.");
      // Let the workspace preserve partial text, but never treat an error as EOF success.
      onEvent(event);
      throw Error(event.error);
    }
    if (onEvent(event) === true || event.done === true) {
      result = event;
      return true;
    }
    return false;
  };
  try {
    for (;;) {
      const { value, done } = await reader.read().catch((error) => {
        if (error.name === "AbortError" || error.name === "TimeoutError") throw error;
        throw Error("Chat connection was lost before completion. Please retry.");
      });
      if (done) {
        if (buffer && consumeLine(buffer)) return result;
        throw Error("Chat stream ended before completion. Please retry.");
      }
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) if (consumeLine(line)) return result;
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
