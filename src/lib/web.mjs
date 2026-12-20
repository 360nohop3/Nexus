import { lookup } from "node:dns/promises";
import { get as https } from "node:https";
import { get as http } from "node:http";
import ipaddr from "ipaddr.js";
import { load } from "cheerio";
import { request, retry, tool, string } from "./core.mjs";
export const fail = (message) => {
  throw Object.assign(Error(message), { safe: true, stop: true });
};
export function publicAddress(address) {
  const a = ipaddr.process(address);
  return (
    a.range() === "unicast" &&
    (a.kind() === "ipv4" || a.match(ipaddr.parse("2000::"), 3))
  );
}
export async function download(raw, resolve = lookup) {
  const signal = AbortSignal.timeout(15000);
  for (let n = 0; n < 5; n++) {
    const u = new URL(raw);
    if (
      !["https:", "http:"].includes(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      u.hostname.includes(":")
    )
      fail("Blocked address or port");
    const ips = await Promise.race([
      resolve(u.hostname, { all: true, family: 4 }),
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("Timeout")), {
          once: true,
        }),
      ),
    ]);
    if (!ips.length || ips.some((i) => !publicAddress(i.address)))
      fail("Blocked private address");
    const r = await retry(
      () =>
        new Promise((ok, bad) => {
          const req = (u.protocol === "https:" ? https : http)(
            u,
            {
              signal,
              agent: false,
              family: 4,
              autoSelectFamily: false,
              lookup: (_, opts, cb) => cb(null, ips[0].address, 4),
              headers: { "Accept-Encoding": "identity" },
            },
            (res) => {
              if (res.statusCode >= 500 || res.statusCode === 429) {
                res.destroy();
                bad(Error("Busy"));
              } else ok(res);
            },
          );
          req.on("error", bad);
        }),
    );
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
      r.destroy();
      raw = new URL(r.headers.location, u).href;
      continue;
    }
    if (r.statusCode !== 200) {
      r.destroy();
      fail("Page unavailable. Supply a public direct link.");
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of r) {
      bytes += chunk.length;
      if (bytes > 5000000) fail("Download exceeds 5 MB");
      chunks.push(chunk);
    }
    return {
      url: u.href,
      type: r.headers["content-type"] || "",
      name:
        r.headers["content-disposition"]?.match(/filename="?([^";]+)/i)?.[1] ||
        u.pathname.split("/").pop(),
      buffer: Buffer.concat(chunks),
    };
  }
  fail("Too many redirects");
}
export function readable({ url, buffer, type }) {
  if (!/^(text\/(html|plain)|application\/xhtml\+xml)/i.test(type))
    fail("Not a web page. Use fetch_file.");
  const $ = load(buffer.toString());
  const title = $("title").text().trim().slice(0, 300);
  $(
    "head,script,style,iframe,nav,footer,aside,form,svg,noscript,.ad,.ads,[hidden],[role=banner]",
  ).remove();
  return {
    url,
    title,
    text: ($("article,main").first().text() || $("body").text())
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 14500),
  };
}
export async function search({ query, max_results = 5 }) {
  const key = process.env.TAVILY_API_KEY;
  const r = await request("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      ...(key
        ? { Authorization: "Bearer " + key }
        : { "X-Tavily-Access-Mode": "keyless" }),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, max_results }),
  });
  return (await r.json()).results
    .slice(0, max_results)
    .map(({ title, url, content }) => ({
      title,
      url,
      text: content.slice(0, 1800),
    }));
}
export const web = [
  tool(
    "web_search",
    "Find current public facts. Cite URLs.",
    {
      query: string(400),
      max_results: { type: "integer", minimum: 1, maximum: 8 },
    },
    ["query"],
    search,
  ),
  tool(
    "fetch_url",
    "Read public HTML or plain text.",
    { url: string() },
    ["url"],
    async ({ url }) => readable(await download(url)),
  ),
];
