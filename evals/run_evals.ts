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
  ["Plot x squared in Python", "run_code"],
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
  for (const [content, expected] of casesToRun) {
    const r = await fetch(
      (process.env.EVAL_URL || "http://localhost:3000") + "/api/guest/chat",
      {
        method: "POST",
        headers: {
          ...(process.env.NEXUS_ACCESS_KEY
            ? {
                Authorization:
                  "Basic " +
                  Buffer.from("nexus:" + process.env.NEXUS_ACCESS_KEY).toString(
                    "base64",
                  ),
              }
            : {}),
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
    const text = (await r.text())
      .trim()
      .split("\n")
      .map((l) => {
        const x = JSON.parse(l);
        return x.delta || x.step || "";
      })
      .join("");
    const ok = r.ok && new RegExp(expected, "i").test(text);
    console.log(ok ? "PASS" : "FAIL", content);
    if (!ok) process.exitCode = 1;
  }
}
evaluate().catch(() => {
  console.error("Evaluation interrupted");
  process.exitCode = 1;
});
