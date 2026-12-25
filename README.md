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
[`docs/CONNECTORS-SETUP.md`](docs/CONNECTORS-SETUP.md).

### Let visitors connect their own GitHub (OAuth)

By default every visitor acts through the deployment's shared
`GITHUB_TOKEN`. To let each visitor connect *their own* GitHub instead:

1. Create an OAuth App at <https://github.com/settings/developers>
   (Homepage URL: your deployment URL; Authorization callback URL:
   `<deployment-origin>/api/connectors/github/callback`).
2. Set `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` in
   Production env, plus a random `NEXUS_SESSION_SECRET`, then redeploy.
3. Visitors open the **Connect** panel and tap **Connect GitHub**.
   Their token is kept in an encrypted, httpOnly cookie in their
   browser — Nexus acts as them, never sees the token in page code,
   and **Disconnect GitHub** forgets it instantly.
