import type { ReactNode } from "react";

export const metadata = { title: "NEXUS", description: "NEXUS AI workspace" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
