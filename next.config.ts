import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["unpdf", "mammoth", "pyodide"],
  outputFileTracingIncludes: {
    "/api/guest/*": ["./node_modules/ffmpeg-static/ffmpeg", "./node_modules/pyodide/**/*"],
  },
  // Serve the workspace at the site root, with no landing page or redirect.
  async rewrites() {
    return {
      beforeFiles: [{ source: "/", destination: "/workspace.html" }],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
    ];
  },
};

export default nextConfig;
