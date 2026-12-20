import { tool, string, request } from "./core.mjs";
import { openai } from "./files.mjs";
import { fail } from "./web.mjs";
const ratio = { type: "string", enum: ["16:9", "1:1", "9:16"] };
async function fal(path, body) {
  return (
    await request(
      "https://queue.fal.run/fal-ai/" + path,
      {
        headers: {
          Authorization: "Key " + process.env.FAL_KEY,
          "Content-Type": "application/json",
        },
        method: body ? "POST" : "GET",
        body: JSON.stringify(body),
      },
      20000,
    )
  ).json();
}
export async function submit(
  kind,
  { prompt, aspect_ratio = "16:9", duration_seconds = 5 },
  emit,
) {
  const v = kind === "video";
  const data = v
    ? {
        prompt,
        aspect_ratio,
        duration: String(duration_seconds),
        resolution: "720p",
        enable_safety_checker: true,
      }
    : {
        prompt,
        image_size: {
          "16:9": "landscape_16_9",
          "1:1": "square_hd",
          "9:16": "portrait_16_9",
        }[aspect_ratio],
        enable_safety_checker: true,
      };
  const { request_id: id } = await fal(
    v ? "wan-25-preview/text-to-video" : "flux/schnell",
    data,
  );
  if (!id) fail("Media job not accepted.");
  emit({ job: { id, kind } });
  return {
    id,
    status: "queued",
    note: "Progress and result will appear in the media panel.",
  };
}
export async function poll(kind, id) {
  if (!["image", "video"].includes(kind) || !/^[-a-zA-Z0-9_]{8,100}$/.test(id))
    fail("Invalid job");
  const path =
    (kind === "image" ? "flux" : "wan-25-preview") + "/requests/" + id;
  const { status, error } = await fal(path + "/status");
  if (error) fail("Generation failed. Try a different prompt.");
  if (status !== "COMPLETED") return { status };
  const result = await fal(path);
  const url = result.video?.url || result.images?.[0]?.url;
  if (!url || new URL(url).protocol !== "https:")
    fail("No generated media returned.");
  return { url, status };
}
export async function speak({ text, voice = "alloy" }, emit) {
  const r = await openai("audio/speech", {
    model: "gpt-4o-mini-tts",
    voice,
    input: text,
  });
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > 3000000) fail("Audio too large. Try shorter text.");
  emit({
    artifact: {
      kind: "audio",
      name: "AI speech.mp3",
      data: b.toString("base64"),
    },
  });
  return { status: "Audio sent to player" };
}
export function media() {
  const tools = [];
  if (process.env.FAL_KEY)
    for (const kind of ["image", "video"])
      tools.push(
        tool(
          "generate_" + kind,
          "Queue a requested " + kind + " and display it in the results panel.",
          {
            prompt: string(),
            aspect_ratio: ratio,
            ...(kind === "video"
              ? { duration_seconds: { type: "integer", enum: [5, 10] } }
              : {}),
          },
          ["prompt"],
          (args, emit) => submit(kind, args, emit),
        ),
      );
  if (process.env.OPENAI_API_KEY)
    tools.push(
      tool(
        "text_to_speech",
        "Read requested text aloud using an AI voice.",
        {
          text: string(1500),
          voice: {
            type: "string",
            enum: ["alloy", "echo", "nova", "sage", "coral"],
          },
        },
        ["text"],
        speak,
      ),
    );
  return tools;
}
