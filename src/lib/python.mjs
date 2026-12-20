import { tool, string, retry } from "./core.mjs";
export async function python({ code }, emit, provider) {
  const sandbox = provider || (await import("@e2b/code-interpreter")).Sandbox;
  const box = await retry(() =>
    sandbox.create({
      allowInternetAccess: false,
      network: { allowPublicTraffic: false },
      timeoutMs: 40000,
      requestTimeoutMs: 9000,
    }),
  );
  try {
    const execution = await box.runCode(code, {
      timeoutMs: 20000,
      requestTimeoutMs: 22000,
    });
    const files = [];
    let total = 0;
    function artifact(name, bytes) {
      if (files.length >= 5 || bytes.length + total > 2000000) return;
      total += bytes.length;
      emit({ artifact: { name, data: bytes.toString("base64") } });
      files.push(name);
    }
    for (const r of execution.results || [])
      if (r.png)
        artifact(
          "chart-" + files.length + ".png",
          Buffer.from(r.png, "base64"),
        );
    const items = await retry(() =>
      box.files.list("/home/user", { requestTimeoutMs: 4000 }),
    );
    for (const item of items) {
      if (files.length >= 5) break;
      if (
        !/^[a-zA-Z0-9 _.-]{1,100}\.(png|csv|xlsx|pdf)$/i.test(item.name) ||
        item.size > 2000000 - total ||
        item.type !== "file"
      )
        continue;
      const bytes = await retry(() =>
        box.files.read("/home/user/" + item.name, {
          format: "bytes",
          requestTimeoutMs: 4000,
        }),
      );
      artifact(item.name, Buffer.from(bytes));
    }
    return {
      stdout: execution.logs.stdout.join("").slice(0, 7000),
      stderr: (
        execution.logs.stderr.join("") + (execution.error?.traceback || "")
      ).slice(0, 6000),
      results: execution.results
        ?.map((r) => r.text)
        .join("\n")
        .slice(0, 2000),
      files,
    };
  } finally {
    await retry(() => box.kill({ requestTimeoutMs: 3000 })).catch(() => {});
  }
}
export const pythonTool = tool(
  "run_code",
  "Run isolated Python for math or analysis. No network. Save CSV, PDF, XLSX, PNG under /home/user. UI supplies downloads.",
  { language: { type: "string", enum: ["python"] }, code: string(12000) },
  ["language", "code"],
  python,
);
