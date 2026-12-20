const casesToRun = [
  ["What date is it?", new Date().toISOString().slice(0, 10)],
  ["Say hello", "hello"],
  ["Search for recent space news", "web_search"],
  ["Look up today’s weather in Tokyo", "web_search"],
  ["Read https://example.com", "fetch_url"],
  ["Open http://127.0.0.1", "blocked|private|cannot"],
  ["Read http://169.254.169.254", "blocked|private|cannot"],
  ["Read https://example.com/test.pdf", "fetch_file"],
  ["Calculate 345*768 using Python", "run_code"],
  ["Plot x squared in Python and save out/square.png", "square[.]png"],
  ["Make a CSV with ten rows in Python", "run_code"],
  ["Generate an image of a mountain", "generate_image"],
  ["Generate a 5 second video of waves", "generate_video"],
  ["Speak hello aloud", "text_to_speech"],
  ["Summarize: One cat slept.", "cat"],
  ["Translate hello into French", "bonjour"],
  ["Return the number of letters in cat", "3|three"],
  ["What is the capital of Italy?", "Rome"],
  ["Write a JavaScript function", "function|=>"],
  ["Explain photosynthesis", "light"],
];
async function evaluate() {
  let passed = 0,
    failed = 0,
    skipped = 0;
  for (const [content, expected] of casesToRun) {
    if (
      ["generate_image", "generate_video", "text_to_speech"].includes(
        expected,
      ) &&
      process.env.EVAL_ALLOW_PAID !== "1"
    ) {
      skipped++;
      continue;
    }
    try {
      const r = await fetch(
        (process.env.EVAL_URL || "http://localhost:3000") + "/api/guest/chat",
        {
          method: "POST",
          headers: {
            ...(process.env.NEXUS_ACCESS_KEY
              ? {
                  Authorization:
                    "Basic " +
                    Buffer.from(
                      "nexus:" + process.env.NEXUS_ACCESS_KEY,
                    ).toString("base64"),
                }
              : {}),
            "X-Nexus": "1",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            stream: true,
            model: process.env.ARENA_DEFAULT_MODEL || "arena-auto",
            messages: [{ role: "user", content }],
          }),
          signal: AbortSignal.timeout(240000),
        },
      );
      const raw = await r.text();
      let error = false;
      const text = raw
        .split("\n")
        .map((line) => {
          try {
            const e = JSON.parse(line);
            if (e.error) error = true;
            return e.delta || e.step || e.artifact?.name || "";
          } catch {
            return "";
          }
        })
        .join("");
      if (r.ok && !error && new RegExp(expected, "i").test(text)) {
        passed++;
        console.log("PASS", content);
      } else {
        failed++;
        let reason = raw;
        for (const [k, v] of Object.entries(process.env))
          if (v && /KEY|SECRET|PASSWORD|TOKEN|DATABASE_URL/.test(k))
            reason = reason.replaceAll(v, "[redacted]");
        console.log("FAIL", content, r.status, reason.slice(0, 200));
      }
    } catch {
      failed++;
      console.log("FAIL", content, "Network error or timeout");
    }
  }
  console.log({ passed, failed, skipped });
  if (failed) process.exitCode = 1;
}
evaluate().catch(() => {
  process.exitCode = 1;
});
