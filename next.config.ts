import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["unpdf", "mammoth", "pyodide"],
  outputFileTracingIncludes: {
    "/api/convert/*": [
      "./src/lib/*.mjs",
      "./node_modules/unpdf/**/*",
      "./node_modules/fflate/**/*",
    ],
    "/api/guest/*": [
      "./vendor/wheels.sha256",
      "./vendor/py/**/*",
      "./src/lib/pyodide-*.mjs",
      "./node_modules/ffmpeg-static/ffmpeg",
      "./node_modules/pyodide/**/*",
    ],
  },
  // The premium liquid-glass UI is the product: it is what "/" serves.
  // The classic React workspace is kept at /workspace (and /workspace.html).
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: "/liquid-glass.html" },
        { source: "/workspace", destination: "/workspace.html" },
        { source: "/classic", destination: "/workspace.html" },
      ],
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
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};

export default nextConfig;
