import { execFile } from "node:child_process";
export async function scan(buffer) {
  if (process.env.CLAMSCAN_PATH) {
    await new Promise((ok, bad) => {
      const child = execFile(
        process.env.CLAMSCAN_PATH,
        ["--no-summary", "-"],
        { timeout: 15000 },
        (err) =>
          err
            ? bad(
                Object.assign(
                  Error("File blocked or malware scanner unavailable."),
                  { safe: true },
                ),
              )
            : ok(),
      );
      child.stdin.on("error", () => {});
      child.stdin.end(buffer);
    });
  }
}
