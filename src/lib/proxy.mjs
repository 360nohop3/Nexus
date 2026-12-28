import { invalid, limited, handle, json, reject, bytes } from "./http.mjs";
const service = (
  name,
  env,
  url,
  header = "Authorization",
  multipart = false,
) => ({
  name,
  env,
  url,
  header,
  method: "POST",
  type: multipart ? "multipart/form-data" : "application/json",
  input: multipart ? 25000000 : 8192,
  output: 10000000,
});
export const providers = new Map([
  [
    "whisper",
    service(
      "OpenAI",
      "OPENAI_API_KEY",
      "https://api.openai.com/v1/audio/transcriptions",
      "Authorization",
      true,
    ),
  ],
  [
    "unstructured",
    service(
      "Unstructured",
      "UNSTRUCTURED_API_KEY",
      "https://api.unstructuredapp.io/general/v0/general",
      "unstructured-api-key",
      true,
    ),
  ],
  [
    "exa",
    service("Exa", "EXA_API_KEY", "https://api.exa.ai/search", "x-api-key"),
  ],
  [
    "firecrawl",
    service(
      "Firecrawl",
      "FIRECRAWL_API_KEY",
      "https://api.firecrawl.dev/v2/search",
    ),
  ],
  [
    "tavily",
    service("Tavily", "TAVILY_API_KEY", "https://api.tavily.com/search"),
  ],
]);
export async function forward(req, res, web = false) {
  if (invalid(req, res) || await limited(req, res, "proxy")) return;
  const route = String(req.query.id || "").toLowerCase();
  return handle(
    req,
    res,
    web ? 8192 : providers.get(route)?.input || 8192,
    async (data) => {
      const type = req.headers["content-type"] || "";
      const input = web ? json(data) : null;
      const id = web ? String(input?.provider).toLowerCase() : route;
      const p = providers.get(id);
      if (!p || (web && p.type !== "application/json"))
        reject(400, "Unknown provider.");
      if (type.split(";")[0] !== p.type)
        reject(415, "Unsupported content type.");
      const custom = req.headers["x-provider-key"],
        connection = req.headers["x-connection-id"];
      if (
        custom !== undefined &&
        (connection !== undefined ||
          web ||
          !/^([\x21-\x7e]{8,300})$/.test(custom))
      )
        reject(400, "Invalid provider credential.");
      if (
        !web &&
        !custom &&
        ![id, p.name.toLowerCase()].includes(connection?.toLowerCase())
      )
        reject(400, "Choose a matching connection.");
      const key = custom || process.env[p.env]?.trim();
      if (!key) reject(503, "Provider not configured.");
      let body = data;
      if (p.type === "application/json") {
        const q = (input || json(data))?.query;
        if (typeof q !== "string" || !q.trim() || q.length > 500)
          reject(400, "Invalid search query.");
        body = JSON.stringify({
          query: q,
          ...(id === "exa"
            ? { numResults: 5, contents: { text: true } }
            : id === "tavily"
              ? { max_results: 5 }
              : { limit: 5 }),
        });
      } else if (!/;\s*boundary=/.test(type))
        reject(400, "Missing form boundary.");
      const result = await fetch(p.url, {
        method: p.method,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(60000),
        headers: {
          "Content-Type": type,
          [p.header]: p.header === "Authorization" ? "Bearer " + key : key,
        },
      });
      if (!result.ok) {
        await result.body?.cancel();
        reject(502, "Provider rejected the request.");
      }
      const mime = result.headers.get("content-type")?.split(";")[0];
      if (
        mime !== "application/json" &&
        !(
          id === "whisper" &&
          ["text/plain", "text/vtt", "application/x-subrip"].includes(mime)
        )
      )
        reject(502, "Unexpected provider response.");
      const raw = (await bytes(result.body, p.output)).toString();
      if (raw.includes(key)) reject(502, "Invalid provider response.");
      if (mime === "application/json") {
        const output = JSON.parse(raw);
        if (JSON.stringify(output).includes(key))
          reject(502, "Invalid provider response.");
        if (web) {
          const list = id === "firecrawl" ? output.data?.web : output.results;
          return res.json({
            results: (Array.isArray(list) ? list : [])
              .slice(0, 5)
              .map((x) => ({
                title: x.title,
                url: x.url,
                text: String(x.text || x.content || x.description || "").slice(
                  0,
                  6000,
                ),
              })),
          });
        }
      }
      res.setHeader("Content-Type", mime);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(raw);
    },
  );
}
