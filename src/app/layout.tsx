import type { ReactNode } from "react";

export const metadata = {
  title: "NEXUS",
  description:
    "AI workspace for chat, files, code execution and coding connectors (GitHub, Vercel, Netlify, databases and more).",
  openGraph: {
    title: "NEXUS — AI Workspace",
    description:
      "Chat, files, code and 50 connector tools — commit, deploy, query and triage from one conversation.",
    type: "website",
  },
};

export const viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover" as const,
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
