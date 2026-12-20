import { tool, string, request } from "./core.mjs";
import { openai } from "./files.mjs";
import { fail } from "./web.mjs";
const ratio = { type: "string", enum: ["16:9", "1:1", "9:16"] };
const imageSizes = [
  "square",
  "square_hd",
  "portrait_4_3",
  "portrait_16_9",
  "landscape_4_3",
  "landscape_16_9",
];
async function fal(path, body) {
  try {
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
  } catch (error) {
    if (error.status === 401 || error.status === 403)
      fail("Fal.ai rejected FAL_KEY. Check the provider key and permissions.");
    if (error.status === 402)
      fail(
        "Fal.ai requires payment or credits for this request. Check the provider account before retrying.",
      );
    if (error.status === 429)
      fail("Fal.ai rate limit reached. Wait before retrying.");
    if (error.status)
      fail(
        `Fal.ai request failed (HTTP ${error.status}). Check provider availability and try again.`,
      );
    fail(
      "Fal.ai could not be reached. Check network access and provider status.",
    );
  }
}
export async function submit(
  kind,
  {
    prompt,
    aspect_ratio = "16:9",
    duration_seconds = 5,
    size = "square_hd",
    count = 1,
  },
  emit,
) {
  const video = kind === "video";
  const data = video
    ? {
        prompt,
        aspect_ratio,
        duration: String(duration_seconds),
        resolution: "720p",
        enable_safety_checker: true,
      }
    : {
        prompt,
        image_size: imageSizes.includes(size) ? size : "square_hd",
        num_images: Math.min(
          4,
          Math.max(1, Number.isInteger(count) ? count : 1),
        ),
        enable_safety_checker: true,
      };
  const { request_id: id } = await fal(
    video ? "wan-25-preview/text-to-video" : "flux/schnell",
    data,
  );
  if (!id) fail("Media job was not accepted by the provider.");
  emit({ job: { id, kind, count: data.num_images || 1 } });
  return {
    id,
    status: "queued",
    note: "Generation queued. Results will appear in the Files panel.",
  };
}
export async function poll(kind, id) {
  if (!["image", "video"].includes(kind) || !/^[-a-zA-Z0-9_]{8,100}$/.test(id))
    fail("Invalid media job ID.");
  const path =
    (kind === "image" ? "flux" : "wan-25-preview") + "/requests/" + id;
  const { status, error } = await fal(path + "/status");
  if (error)
    fail(
      "Generation failed. Try a different prompt or check the provider account.",
    );
  if (status !== "COMPLETED") return { status };
  const result = await fal(path);
  const urls =
    kind === "image"
      ? (result.images || []).map((image) => image.url).filter(Boolean)
      : [result.video?.url].filter(Boolean);
  if (
    !urls.length ||
    urls.some((url) => {
      try {
        return new URL(url).protocol !== "https:";
      } catch {
        return true;
      }
    })
  )
    fail(
      "The provider completed the job but returned no valid downloadable media.",
    );
  return { urls, url: urls[0], status };
}
export async function speak({ text, voice = "alloy" }, emit) {
  const r = await openai("audio/speech", {
    model: "gpt-4o-mini-tts",
    voice,
    input: text,
  });
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > 3000000)
    fail("Audio result exceeds the 3 MB output limit. Try shorter text.");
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
  if (process.env.FAL_KEY?.trim()) {
    tools.push(
      tool(
        "generate_image",
        "Generate images only when the user explicitly asks. Return each result inline with a download link.",
        {
          prompt: string(2000),
          size: { type: "string", enum: imageSizes },
          count: { type: "integer", minimum: 1, maximum: 4 },
        },
        ["prompt"],
        (args, emit) => submit("image", args, emit),
      ),
    );
    tools.push(
      tool(
        "generate_video",
        "Generate a requested short video. Do not generate unless explicitly asked.",
        {
          prompt: string(2000),
          aspect_ratio: ratio,
          duration_seconds: { type: "integer", enum: [5, 10] },
        },
        ["prompt"],
        (args, emit) => submit("video", args, emit),
      ),
    );
  }
  if (!process.env.FAL_KEY?.trim() && process.env.OPENAI_API_KEY?.trim()) {
    tools.push(
      tool(
        "generate_image",
        "Generate one explicitly requested image for the Files panel.",
        { prompt: string(2000) },
        ["prompt"],
        async ({ prompt }, emit) => {
          const response = await openai("images/generations", {
            model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-flare",
            prompt,
            n: 1,
            size: "1024x1024",
            output_format: "png",
          });
          const data = (await response.json()).data?.[0]?.b64_json;
          if (
            typeof data !== "string" ||
            data.length > 12000000 ||
            !data.startsWith("iVBORw0KGgo") ||
            !/^([a-zA-Z0-9+/]*)={0,2}$/.test(data)
          )
            fail("OpenAI did not return a valid sized PNG.");
          const name = "Generated image.png";
          emit({ artifact: { name, data, kind: "image", mime: "image/png" } });
          return { downloaded: true, name, images: [name] };
        },
      ),
    );
  }
  if (process.env.OPENAI_API_KEY?.trim())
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
