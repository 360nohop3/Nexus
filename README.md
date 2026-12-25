# Nexus

Your AI assistant for chat, files, code and coding connectors.

## Easiest way — run it yourself (no Vercel)

You need [Node.js](https://nodejs.org) 22 or newer installed. Then:

```bash
git clone https://github.com/360nohop3/Nexus.git
cd Nexus
npm install
npm run setup
```

`npm run setup` asks for your Arena API key (and optionally connector
tokens such as GitHub, Vercel, Netlify), saves them to a local
`.env.local`, generates your login key, and starts Nexus for you.

1. Open **http://localhost:3000** in your browser.
2. Sign in with username `nexus` and the **login key shown by setup**
   (you'll be asked once, in the app itself — it then remembers you).
3. Keep that terminal open while using Nexus; press Ctrl+C to stop.

Good to know:

- **Start again anytime:** `npm start`. **Change keys anytime:** `npm run setup` again.
- **For everyone:** anyone on your home network (family, teammates) can
  open `http://<your-computer-IP>:3000` and sign in with the same key.
  No accounts to create, nothing to configure per person.
- **Private by default:** your keys stay in `.env.local` on your machine
  (gitignored, never committed). Chat and files stay local too.
- **Skip steps later:** the Connect panel inside Nexus shows which
  services are connected and exactly which setting is missing.

## Hosted way (Vercel)

Connect this repo to Vercel, set `ARENA_API_KEY` and `NEXUS_ACCESS_KEY`
under **Settings → Environment Variables → Production**, and deploy the
`main` branch. See [`.env.example`](.env.example) for every variable and
[`NEXUS.md`](NEXUS.md) for the full guide. Connecting each of the Top 10
coding connectors (where to create its token and which env vars to set):
[`docs/CONNECTORS-SETUP.md`](docs/CONNECTORS-SETUP.md). Secret rotation
for every variable: [`docs/ROTATION.md`](docs/ROTATION.md). Everything
still outstanding lives in [`docs/PENDING.md`](docs/PENDING.md).

### What Nexus can do

- **50 tools**: chat with 26+ live-fetched Arena models, search/fetch the
  web, create files and ZIPs, run Python code — plus connector tools.
- **Top 10 coding connectors** (GitHub, Vercel, Netlify, GitLab, Supabase,
  Neon, Cloudflare, Sentry, Render, Hugging Face): commit files, deploy
  sites, query databases, manage DNS, triage errors — writes asked for
  approval first, with per-connector auto-approve switches.
- **Two ways to connect**: owner env tokens on the server, or each user
  pastes their own token in the Connect panel (this tab only, never
  stored server-side). GitHub uses one-click OAuth instead.
- Privacy policy (`/privacy`) and Terms (`/terms`) pages ship with the app.

### Let visitors connect their own GitHub (OAuth) — recommended

Each visitor can connect *their own* GitHub instead of acting through a
shared deployment token (a shared `GITHUB_TOKEN` still works as a
fallback when set):

1. Create an OAuth App at <https://github.com/settings/developers>
   (Homepage URL: your deployment URL; Authorization callback URL:
   `<deployment-origin>/api/connectors/github/callback`).
2. Set `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` in
   Production env, plus random `NEXUS_SESSION_SECRET` and
   `NEXUS_APPROVAL_SECRET` values, then redeploy (see
   [`docs/ROTATION.md`](docs/ROTATION.md)).
3. Visitors open the **Connect** panel and tap **Connect GitHub**.
   Their token is kept in an encrypted, httpOnly cookie in their
   browser — Nexus acts as them, never sees the token in page code,
   and **Disconnect GitHub** forgets it instantly.
