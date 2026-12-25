export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.NEXUS_ACCESS_KEY)
    console.warn(
      process.env.NEXUS_REQUIRE_ACCESS_KEY === "1" ||
        process.env.VERCEL_ENV === "production" ||
        process.env.NODE_ENV === "production"
        ? "Nexus API disabled: configure NEXUS_ACCESS_KEY (required in production)."
        : "WARNING: Nexus is open without NEXUS_ACCESS_KEY. Public use may incur provider costs.",
    );
  const { toolDiagnostics } = await import("./lib/tools.mjs");
  const { enabled, disabled, notes } = toolDiagnostics();
  console.info(JSON.stringify({ event: "nexus_tool_configuration", enabled, disabled, notes }));
}
