// Validation for chat messages. Content is either a string or, for the final
// user message only, an array of text parts and inline image parts.
export const MAX_IMAGES = 4;
export const MAX_IMAGE_CHARS = 1_400_000; // one data URL, after browser compression
export const MAX_IMAGE_TOTAL = 3_400_000; // all images together (Vercel body limit is 4.5 MB)
const MAX_TEXT = 44000;
const MAX_TOTAL_TEXT = 90000;
const ROLES = new Set(["system", "user", "assistant"]);
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const bad = (error) => ({ error });
const only = (value, keys) =>
  value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).every((key) => keys.includes(key));

export function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 22)
    return bad("Invalid message history.");
  let textTotal = 0;
  let imageTotal = 0;
  let imageCount = 0;
  let lastText = "";
  const clean = [];
  for (const [index, message] of messages.entries()) {
    if (!message || !ROLES.has(message.role)) return bad("Invalid message history.");
    if (typeof message.content === "string") {
      if (message.content.length > MAX_TEXT) return bad("Invalid message history.");
      textTotal += message.content.length;
      lastText = message.content;
      clean.push({ role: message.role, content: message.content });
      continue;
    }
    // A number, boolean or object is not a message at all. It used to fall
    // through to the array branch and be answered with "Images can only be
    // attached to your latest message.", which described a problem the caller
    // never had.
    if (!Array.isArray(message.content))
      return bad("Message text must be a string.");
    const last = index === messages.length - 1;
    if (
      message.role !== "user" ||
      !last ||
      message.content.length < 2 ||
      message.content.length > MAX_IMAGES + 1
    )
      return bad("Images can only be attached to your latest message.");
    const parts = [];
    let text = "";
    for (const part of message.content) {
      if (part?.type === "text" && only(part, ["type", "text"]) && typeof part.text === "string") {
        if (part.text.length > MAX_TEXT) return bad("Invalid message history.");
        text += (text ? "\n" : "") + part.text;
        parts.push({ type: "text", text: part.text });
      } else if (
        part?.type === "image_url" &&
        only(part, ["type", "image_url"]) &&
        only(part.image_url, ["url"]) &&
        typeof part.image_url.url === "string"
      ) {
        const url = part.image_url.url;
        if (!DATA_IMAGE.test(url))
          return bad("Attach images as PNG, JPEG, WebP or GIF files.");
        if (url.length > MAX_IMAGE_CHARS)
          return bad("An image is too large. Try a smaller one.");
        imageTotal += url.length;
        imageCount++;
        parts.push({ type: "image_url", image_url: { url } });
      } else return bad("Invalid message history.");
    }
    if (!text.trim() || !imageCount || imageCount > MAX_IMAGES)
      return bad("Add a question and 1 to " + MAX_IMAGES + " images.");
    if (imageTotal > MAX_IMAGE_TOTAL)
      return bad("Images are too large together. Attach fewer or smaller images.");
    textTotal += text.length;
    lastText = text;
    clean.push({ role: "user", content: parts });
  }
  if (textTotal > MAX_TOTAL_TEXT) return bad("Invalid chat settings or request size.");
  return { messages: clean, text: lastText, images: imageCount };
}
