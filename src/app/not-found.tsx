import type { CSSProperties } from "react";

const wrap: CSSProperties = {
  maxWidth: 640,
  margin: "0 auto",
  padding: "64px 20px",
  textAlign: "center",
  lineHeight: 1.65,
  fontFamily: "system-ui, sans-serif",
};

export const metadata = {
  title: "Not found — Nexus",
  description: "That page does not exist in Nexus.",
};

export default function NotFound() {
  return (
    <main style={wrap}>
      <p style={{ fontSize: 48, margin: "0 0 8px" }} aria-hidden="true">
        ◎
      </p>
      <h1>404 — page not found</h1>
      <p>
        The page you’re looking for doesn’t exist. It may have moved, or
        the link may have a typo.
      </p>
      <p>
        <a href="/">← Back to Nexus</a>
        {" · "}
        <a href="/privacy">Privacy policy</a>
        {" · "}
        <a href="/terms">Terms</a>
      </p>
    </main>
  );
}
