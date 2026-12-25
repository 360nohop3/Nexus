import type { CSSProperties } from "react";

// Draft privacy policy. Owner: review before enabling payments — payment
// providers (Razorpay/Stripe) require a real, accurate policy. Replace
// bracketed placeholders with the business's legal contact details.

const wrap: CSSProperties = {
  maxWidth: 760,
  margin: "0 auto",
  padding: "32px 20px 64px",
  lineHeight: 1.65,
  fontFamily: "system-ui, sans-serif",
};

export const metadata = {
  title: "Nexus — Privacy Policy",
  description: "How Nexus handles your data.",
};

export default function PrivacyPage() {
  return (
    <main style={wrap}>
      <h1>Nexus Privacy Policy</h1>
      <p>
        <em>Last updated: 21 December 2026 (draft — under owner review)</em>
      </p>

      <h2>What Nexus is</h2>
      <p>
        Nexus is an AI coding assistant. You chat with AI models, and Nexus
        can act on the third-party services (connectors) you choose to link —
        for example GitHub, Vercel, Netlify, Supabase or Neon — using
        credentials you provide.
      </p>

      <h2>Information we process</h2>
      <ul>
        <li>
          <strong>Your messages and files.</strong> Chat prompts, uploaded
          files and generated files are processed in memory to produce
          replies and are not stored in a Nexus database. They are sent to
          the AI provider (Arena) and, when you ask Nexus to use a
          connector, to that service.
        </li>
        <li>
          <strong>Connector credentials.</strong> Server-configured tokens
          live only in the server environment. If you connect GitHub, your
          GitHub access token is stored only in an encrypted, httpOnly
          cookie in your own browser — Nexus has no user database and
          cannot read it back server-side except to act for you. If you
          paste a connector token into the Connect panel, it is kept only
          in your tab&apos;s session storage, sent with your own requests,
          and forgotten when the tab closes.
        </li>
        <li>
          <strong>Technical data.</strong> Standard server logs (IP
          address, timestamps, routes) are kept by our hosting provider
          for security and debugging. Rate limiting uses IP addresses in
          memory only.
        </li>
        <li>
          <strong>Local browser storage.</strong> Your access key, files,
          chat history, auto-approve toggles and pasted tokens (session
          only) may be stored in your browser so Nexus works across
          visits. Clearing site data removes them.
        </li>
      </ul>

      <h2>Subprocessors</h2>
      <p>Depending on what you use, data may be processed by:</p>
      <ul>
        <li>Vercel — hosting (this site runs on Vercel).</li>
        <li>Arena — AI model inference for chat responses.</li>
        <li>GitHub — only if you connect it or ask Nexus to use it.</li>
        <li>
          Connectors you enable (Vercel, Netlify, GitLab, Supabase, Neon,
          Cloudflare, Sentry, Render, Hugging Face) — only for actions you
          request.
        </li>
      </ul>

      <h2>What we do not do</h2>
      <ul>
        <li>We do not sell personal information.</li>
        <li>We do not store your connector tokens on our servers beyond
          the server environment variables the site owner configured.</li>
        <li>We do not use your chats to train models.</li>
      </ul>

      <h2>Your choices</h2>
      <ul>
        <li>Disconnect GitHub any time in the Connect panel.</li>
        <li>Remove pasted tokens with the Remove button, or close the tab.</li>
        <li>Delete your browser’s site data to erase everything stored locally.</li>
      </ul>

      <h2>Contact</h2>
      <p>
        Questions about privacy: [owner contact email — to be added before
        launch]. Until accounts launch, the site is operated by an
        individual hobbyist; treat promises above as best-effort.
      </p>

      <h2>Changes</h2>
      <p>
        We may update this policy as the product changes. Material changes
        will be reflected here with a new date.
      </p>
    </main>
  );
}
